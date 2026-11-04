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
    $first = login($repo); $second = login($repo); $next = 'Otra frase de prueba para MariaDB';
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
echo "5 escenarios con MariaDB real aprobados.\n";
