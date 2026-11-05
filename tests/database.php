<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
if (!getenv('TEST_DB_HOST')) { echo "Integracion MariaDB pendiente del servicio de pruebas en CI.\n"; exit; }
$database = getenv('TEST_DB_NAME');
if ($database !== 'inventario_test') { throw new RuntimeException('Solo se permite la base efimera inventario_test.'); }
$pdo = new PDO('mysql:host=' . getenv('TEST_DB_HOST') . ';port=3306;dbname=' . $database . ';charset=utf8mb4', getenv('TEST_DB_USER'), getenv('TEST_DB_PASS'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
check($pdo->query('SHOW TABLES')->fetchAll() === [], 'La base de prueba debe estar vacia.');
foreach (['001_inventario.sql', '002_autenticacion.sql'] as $file) {
    $statement = $pdo->query(file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
    while ($statement->nextRowset()) {}
    $statement->closeCursor();
}
$pdo->prepare('INSERT INTO usuarios (nombre_usuario, password_hash) VALUES (?, ?)')->execute(['test-admin', NODE_HASH]);
$id = (string) $pdo->lastInsertId();
$pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'ADMIN'")->execute([$id]);
$repo = new Inventory\DatabaseRepository(['host' => getenv('TEST_DB_HOST'), 'user' => getenv('TEST_DB_USER'), 'password' => getenv('TEST_DB_PASS'), 'database' => $database]);

scenario('MariaDB: login, rol, hash binario, perfil y auditoria', function () use ($repo, $pdo) {
    $response = login($repo); check($response['status'] === 200, 'login SQL');
    check($response['body']['user']['roles'] === ['ADMIN'], 'rol SQL');
    $statement = $pdo->prepare('SELECT COUNT(*) FROM sesiones_usuario WHERE token_hash = ?'); $statement->execute([hash('sha256', token($response), true)]);
    check((int) $statement->fetchColumn() === 1, 'token binario SQL');
    check(callApi($repo, '/auth/me', [], $response)['status'] === 200, 'perfil SQL');
    check((int) $pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion = 'AUTH_LOGIN'")->fetchColumn() === 1, 'auditoria SQL');
    check($repo->findUser("' OR 1=1 --") === null, 'consulta parametrizada');
});
scenario('MariaDB: expiracion absoluta, inactividad y logout', function () use ($repo, $pdo) {
    $session = login($repo);
    $pdo->prepare('UPDATE sesiones_usuario SET creada_en = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 2 DAY), expira_en = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 DAY) WHERE token_hash = ?')->execute([hash('sha256', token($session), true)]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'expirada');
    $session = login($repo);
    $pdo->prepare('UPDATE sesiones_usuario SET ultima_actividad_en = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 31 MINUTE) WHERE token_hash = ?')->execute([hash('sha256', token($session), true)]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'inactiva');
    $session = login($repo);
    check(callApi($repo, '/auth/logout', [], $session)['status'] === 204 && callApi($repo, '/auth/me', [], $session)['status'] === 401, 'logout SQL');
});
scenario('MariaDB: rollback si falla la auditoria durante login', function () use ($repo, $pdo) {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM sesiones_usuario')->fetchColumn();
    $pdo->exec('RENAME TABLE auditoria_eventos TO auditoria_eventos_test_backup');
    try {
        check(login($repo)['status'] === 503, 'error controlado');
        check((int) $pdo->query('SELECT COUNT(*) FROM sesiones_usuario')->fetchColumn() === $count, 'sesion revertida');
    } finally { $pdo->exec('RENAME TABLE auditoria_eventos_test_backup TO auditoria_eventos'); }
});
scenario('MariaDB: cambiar contraseña revoca sesiones y evita sobrescribir cambios concurrentes', function () use ($repo) {
    $first = login($repo); $second = login($repo); $next = 'Nueva123';
    check(callApi($repo, '/auth/password', ['currentPassword' => TEST_PASSWORD, 'newPassword' => $next], $first)['status'] === 200, 'cambio SQL');
    check(callApi($repo, '/auth/me', [], $second)['status'] === 401, 'revocacion SQL');
    $user = $repo->findUser('test-admin'); check(password_verify($next, $user['password_hash']), 'hash SQL');
    check(!$repo->changePassword((string) $user['id'], NODE_HASH, NODE_HASH, str_repeat('a', 32)), 'proteccion concurrencia');
});
scenario('MariaDB: contadores y limpieza', function () use ($repo) {
    $key = random_bytes(32); $window = (int) floor(time() / 900);
    check($repo->consumeLimit($key, $window, 1), 'primero permitido');
    check(!$repo->consumeLimit($key, $window, 1), 'segundo bloqueado');
    $repo->cleanup(); $repo->ping();
});

// These scenarios run only in the ephemeral inventario_test database above.
$pdo->prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?')->execute([NODE_HASH, $id]);
$adminSession = login($repo);
$adminBody = ['username' => 'second-admin', 'email' => 'second@example.test', 'active' => true, 'password' => 'Admin123'];
function adminSql(Inventory\DatabaseRepository $repo, array $session, string $method = 'GET', string $path = '/admins', array $body = [], array $query = []): array
{
    return callApi($repo, $path, $body, $session, ['method' => $method, 'query' => $query]);
}
function adminFields(Inventory\AdminRecord $record, array $changes = []): array
{
    return array_replace(['username' => $record->username, 'email' => $record->email, 'active' => $record->active, 'version' => $record->version], $changes);
}
$secondAdmin = null;
scenario('MariaDB Admins: alta atomica, rol ADMIN, hash y auditoria sin secretos', function () use ($repo, $pdo, $adminSession, $adminBody, &$secondAdmin) {
    $response = adminSql($repo, $adminSession, 'POST', '/admins', $adminBody);
    check($response['status'] === 201, 'alta SQL'); $secondAdmin = $response['body'];
    $user = $repo->findUser('second-admin'); check(password_verify('Admin123', $user['password_hash']), 'hash SQL');
    $login = callApi($repo, '/auth/login', ['username' => 'second-admin', 'password' => 'Admin123']);
    check($login['status'] === 200 && $login['body']['user']['roles'] === ['ADMIN'], 'rol y login SQL');
    $audit = $pdo->query("SELECT antes, despues FROM auditoria_eventos WHERE accion = 'ADMIN_CREATED' ORDER BY id DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    check($audit['antes'] === null && !str_contains($audit['despues'], 'Admin123') && !str_contains($audit['despues'], 'password'), 'auditoria sin secretos');
});
scenario('MariaDB Admins: duplicados no sobrescriben cuentas y filtros son parametrizados', function () use ($repo, $pdo, $adminSession, $adminBody) {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    foreach ([['username' => 'SECOND-ADMIN', 'email' => null], ['username' => 'third-admin']] as $changes) {
        check(adminSql($repo, $adminSession, 'POST', '/admins', array_replace($adminBody, $changes))['status'] === 409, 'duplicado');
    }
    check((int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn() === $count, 'sin altas parciales');
    check($repo->listAdmins("' OR 1=1 --", 'all', 1)->total === 0, 'busqueda parametrizada');
    check($repo->listAdmins('%', 'all', 1)->total === 0, 'comodin literal');
});
scenario('MariaDB Admins: usuarios lectores y roles revocados no acceden', function () use ($repo, $pdo, $adminSession, $adminBody) {
    $pdo->prepare('INSERT INTO usuarios (nombre_usuario, password_hash) VALUES (?, ?)')->execute(['viewer', NODE_HASH]);
    $viewerId = (string) $pdo->lastInsertId();
    $pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'LECTOR'")->execute([$viewerId]);
    $viewer = callApi($repo, '/auth/login', ['username' => 'viewer', 'password' => TEST_PASSWORD]);
    check(adminSql($repo, $viewer)['status'] === 403, 'lector');
    check(adminSql($repo, $viewer, 'POST', '/admins', $adminBody)['status'] === 403, 'alta por lector');
    $other = callApi($repo, '/auth/login', ['username' => 'second-admin', 'password' => 'Admin123']);
    $otherId = $other['body']['user']['id'];
    $pdo->prepare('DELETE FROM usuario_roles WHERE usuario_id = ?')->execute([$otherId]);
    check(adminSql($repo, $other)['status'] === 403, 'rol revalidado por solicitud');
    $pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'ADMIN'")->execute([$otherId]);
});
scenario('MariaDB Admins: edicion concurrente, baja y revocacion de sesiones', function () use ($repo, $pdo, $adminSession, &$secondAdmin) {
    $otherSession = callApi($repo, '/auth/login', ['username' => 'second-admin', 'password' => 'Admin123']);
    $secondAdmin = $repo->listAdmins('second-admin', 'all', 1)->items[0];
    $old = $secondAdmin;
    $response = adminSql($repo, $adminSession, 'PATCH', '/admins/' . $old->id->value, adminFields($old, ['email' => 'edited@example.test']));
    check($response['status'] === 200 && $response['body']->email === 'edited@example.test', 'edicion');
    check(adminSql($repo, $adminSession, 'PATCH', '/admins/' . $old->id->value, adminFields($old))['status'] === 409, 'conflicto de version');
    $secondAdmin = $response['body'];
    $response = adminSql($repo, $adminSession, 'PATCH', '/admins/' . $old->id->value, adminFields($secondAdmin, ['active' => false]));
    check($response['status'] === 200 && !$response['body']->active, 'baja'); $secondAdmin = $response['body'];
    check(callApi($repo, '/auth/me', [], $otherSession)['status'] === 401, 'sesion revocada');
    check(callApi($repo, '/auth/login', ['username' => 'second-admin', 'password' => 'Admin123'])['status'] === 401, 'inactivo no inicia');
    $events = $pdo->query("SELECT antes, despues FROM auditoria_eventos WHERE accion = 'ADMIN_UPDATED' ORDER BY id DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    check(json_decode($events['antes'], true)['active'] === true && json_decode($events['despues'], true)['active'] === false, 'historial antes/despues');
});
scenario('MariaDB Admins: protege cuenta propia y vuelve a validar al actor dentro de la transaccion', function () use ($repo, $pdo, $id, $adminSession, &$secondAdmin) {
    $own = $repo->listAdmins('test-admin', 'all', 1)->items[0];
    check(adminSql($repo, $adminSession, 'PATCH', '/admins/' . $id, adminFields($own, ['active' => false]))['status'] === 409, 'cuenta propia');
    try {
        $repo->updateAdmin($secondAdmin->id, new Inventory\UserId($id), Inventory\AdminInput::parse(adminFields($own, ['active' => false]), false), str_repeat('b', 32));
        check(false, 'actor inactivo debe fallar');
    } catch (Inventory\HttpFailure $error) { check($error->status === 403, 'actor revalidado bajo bloqueo'); }
    check((int) $pdo->query('SELECT activo FROM usuarios WHERE id = ' . (int) $id)->fetchColumn() === 1, 'administrador sigue activo');
    $response = adminSql($repo, $adminSession, 'PATCH', '/admins/' . $secondAdmin->id->value, adminFields($secondAdmin, ['active' => true]));
    check($response['status'] === 200 && $response['body']->active, 'reactivacion');
});
scenario('MariaDB Admins: auditoria fallida revierte usuario y rol', function () use ($repo, $pdo, $adminSession, $adminBody) {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    $roles = (int) $pdo->query('SELECT COUNT(*) FROM usuario_roles')->fetchColumn();
    $pdo->exec('RENAME TABLE auditoria_eventos TO auditoria_eventos_test_backup');
    try {
        check(adminSql($repo, $adminSession, 'POST', '/admins', array_replace($adminBody, ['username' => 'rollback-admin', 'email' => null]))['status'] === 503, 'fallo controlado');
        check((int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn() === $count, 'usuario revertido');
        check((int) $pdo->query('SELECT COUNT(*) FROM usuario_roles')->fetchColumn() === $roles, 'rol revertido');
    } finally { $pdo->exec('RENAME TABLE auditoria_eventos_test_backup TO auditoria_eventos'); }
});
scenario('MariaDB Admins: conserva BIGINT por encima del entero seguro de JavaScript', function () use ($repo, $pdo) {
    $large = '9007199254740993';
    $pdo->prepare('INSERT INTO usuarios (id, nombre_usuario, password_hash) VALUES (?, ?, ?)')->execute([$large, 'large-id', NODE_HASH]);
    $pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'ADMIN'")->execute([$large]);
    $page = $repo->listAdmins('large-id', 'all', 1);
    check($page->items[0]->id->value === $large && str_contains(json_encode($page), '"id":"9007199254740993"'), 'id exacto SQL y JSON');
});

echo "12 escenarios con MariaDB real aprobados.\n";
