<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
if (!getenv('TEST_DB_HOST')) { echo "Integracion MariaDB pendiente del servicio de pruebas en CI.\n"; exit; }
$database = getenv('TEST_DB_NAME');
if ($database !== 'inventario_test') { throw new RuntimeException('Solo se permite la base efimera inventario_test.'); }
$testPort = (int) (getenv('TEST_DB_PORT') ?: 3306);
check($testPort >= 1 && $testPort <= 65535, 'Puerto de prueba valido.');
$pdo = new PDO('mysql:host=' . getenv('TEST_DB_HOST') . ';port=' . $testPort . ';dbname=' . $database . ';charset=utf8mb4', getenv('TEST_DB_USER'), getenv('TEST_DB_PASS'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
check($pdo->query('SHOW TABLES')->fetchAll() === [], 'La base de prueba debe estar vacia.');
foreach (['001_inventario.sql', '002_autenticacion.sql', '003_resguardos_precios.sql', '004_resguardo_computo.sql', '005_ciclo_activos.sql', '006_estatus_almacen.sql', '007_observaciones_equipos.sql', '008_salidas_activos.sql', '009_control_operativo.sql', '010_texto_estatus_legado.sql', '011_seguimiento_licencias.sql'] as $file) {
    $statement = $pdo->query(file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
    while ($statement->nextRowset()) {}
    $statement->closeCursor();
}
$pdo->prepare('INSERT INTO usuarios (nombre_usuario, password_hash) VALUES (?, ?)')->execute(['test-admin', NODE_HASH]);
$id = (string) $pdo->lastInsertId();
$pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'ADMIN'")->execute([$id]);
$repo = new Inventory\DatabaseRepository(['host' => getenv('TEST_DB_HOST'), 'port' => $testPort, 'user' => getenv('TEST_DB_USER'), 'password' => getenv('TEST_DB_PASS'), 'database' => $database]);

scenario('MariaDB: login, rol, hash binario, perfil y auditoria', function () use ($repo, $pdo) {
    $response = login($repo); check($response['status'] === 200, 'login SQL');
    check($response['body']['user']['roles'] === ['ADMIN'], 'rol SQL');
    $statement = $pdo->prepare('SELECT COUNT(*) FROM sesiones_usuario WHERE token_hash = ?'); $statement->execute([hash('sha256', token($response), true)]);
    check((int) $statement->fetchColumn() === 1, 'token binario SQL');
    $profile = callApi($repo, '/auth/me', [], $response);
    check($profile['status'] === 200, 'perfil SQL');
    check($profile['headers']['Set-Cookie'] === $response['headers']['Set-Cookie'], 'Abrir el inventario renueva la misma cookie.');
    check(!isset($profile['body']['user']['renewal_due']), 'Metadatos de sesión separados del usuario.');
    check((int) $pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion = 'AUTH_LOGIN'")->fetchColumn() === 1, 'auditoria SQL');
    check($repo->findUser("' OR 1=1 --") === null, 'consulta parametrizada');
});
scenario('MariaDB: una sesión de larga duración vuelve tras meses de inactividad y sigue siendo revocable', function () use ($repo, $pdo) {
    $session = login($repo);
    $hash = hash('sha256', token($session), true);
    $pdo->prepare('UPDATE sesiones_usuario SET creada_en = UTC_TIMESTAMP(6) - INTERVAL 700 DAY,
        ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 390 DAY, expira_en = UTC_TIMESTAMP(6) + INTERVAL 10 DAY WHERE token_hash = ?')->execute([$hash]);
    $list = callApi($repo, '/admins', [], $session, ['method' => 'GET']);
    check($list['status'] === 200 && $list['headers']['X-Session-Renew'] === '1' && !isset($list['headers']['Set-Cookie']), 'La consulta funciona y solicita renovar.');
    $profile = callApi($repo, '/auth/me', [], $session);
    check($profile['status'] === 200 && token($profile) === token($session), 'La misma sesión se renueva.');
    $expiry = $pdo->prepare('SELECT TIMESTAMPDIFF(DAY, UTC_TIMESTAMP(6), expira_en) FROM sesiones_usuario WHERE token_hash = ?');
    $expiry->execute([$hash]);
    check((int)$expiry->fetchColumn() >= Inventory\SESSION_COOKIE_DAYS - 1, 'Se extendió la fecha en MariaDB.');
    $list = callApi($repo, '/admins', [], $session, ['method' => 'GET']);
    check($list['status'] === 200 && !isset($list['headers']['X-Session-Renew']), 'Las siguientes consultas normales no piden otra renovación.');
    $logout = callApi($repo, '/auth/logout', [], $session);
    check($logout['status'] === 204 && str_contains($logout['headers']['Set-Cookie'], 'Max-Age=0;'), 'El cierre manual borra la cookie.');
    check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'Una sesión revocada no se renueva.');
});
scenario('MariaDB: solo se actualizan las sesiones anteriores que aún eran válidas', function () use ($repo, $pdo) {
    $session = login($repo);
    $hash = hash('sha256', token($session), true);
    $pdo->prepare('UPDATE sesiones_usuario SET creada_en = UTC_TIMESTAMP(6) - INTERVAL 9 HOUR,
        expira_en = UTC_TIMESTAMP(6) - INTERVAL 1 HOUR WHERE token_hash = ?')->execute([$hash]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'Respeta un vencimiento anterior.');
    $pdo->prepare('UPDATE sesiones_usuario SET creada_en = UTC_TIMESTAMP(6) - INTERVAL 5 HOUR,
        expira_en = UTC_TIMESTAMP(6) + INTERVAL 3 HOUR, ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 31 MINUTE WHERE token_hash = ?')->execute([$hash]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'La actualización no reactiva una sesión ya vencida por inactividad.');
    $pdo->prepare('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 5 MINUTE WHERE token_hash = ?')->execute([$hash]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 200, 'Una sesión anterior vigente continúa sin volver a pedir credenciales.');
    $pdo->prepare('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 31 MINUTE WHERE token_hash = ?')->execute([$hash]);
    check(callApi($repo, '/auth/me', [], $session)['status'] === 200, 'Una sesión actualizada ya no está sujeta al plazo anterior.');
});
scenario('MariaDB: la actividad de la sesión se escribe como máximo una vez por minuto', function () use ($repo, $pdo) {
    $session = login($repo);
    $hash = hash('sha256', token($session), true);
    $activity = static function () use ($pdo, $hash): string {
        $statement = $pdo->prepare('SELECT ultima_actividad_en FROM sesiones_usuario WHERE token_hash = ?');
        $statement->execute([$hash]);
        return (string) $statement->fetchColumn();
    };
    $read = static fn() => callApi($repo, '/dashboard', [], $session, ['method' => 'GET']);
    $pdo->prepare('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 10 SECOND WHERE token_hash = ?')->execute([$hash]);
    $recent = $activity();
    check($read()['status'] === 200, 'Una consulta con actividad reciente responde.');
    check($activity() === $recent, 'Una actividad de hace segundos no se vuelve a escribir.');
    $pdo->prepare('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) - INTERVAL 5 MINUTE WHERE token_hash = ?')->execute([$hash]);
    $old = $activity();
    check($read()['status'] === 200, 'Una consulta con actividad antigua responde.');
    check($activity() > $old, 'Una actividad de hace minutos se actualiza.');
    $me = callApi($repo, '/auth/me', [], $session);
    check($me['status'] === 200 && in_array('ADMIN', $me['body']['user']['roles'], true), 'Los roles llegan en la misma consulta de la sesión.');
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


require dirname(__DIR__) . '/api/private/src/LegacyImport.php';
$legacyFixture = ['version' => 'bd-inv-fixture-v1', 'sourceSha256' => str_repeat('d', 64),
    'catalogs' => json_decode(file_get_contents(dirname(__DIR__) . '/database/seeds/legacy_catalogs.json'), true, 512, JSON_THROW_ON_ERROR),
    'users' => [['username' => 'test-admin', 'role' => 'LECTOR', 'hash' => NODE_HASH], ['username' => 'legacy-admin-fixture', 'role' => 'ADMIN', 'hash' => NODE_HASH]]];
$importer = new Inventory\LegacyImport($pdo);
scenario('MariaDB migracion: importa catalogos y cuentas preservando las cuentas existentes', function () use ($repo, $pdo, $legacyFixture, $importer) {
    $before = $repo->findUser('test-admin');
    $result = $importer->apply($legacyFixture);
    check($result['alreadyApplied'] === false && count($result['usersCreated']) === 1 && in_array('test-admin', $result['usersPreserved'], true), 'altas y conservacion');
    check($result['existingAccountsPreserved'] && $result['inventoryPreserved'], 'protecciones');
    check($result['catalogsInserted'] === ['areas' => 28, 'locations' => 20, 'brands' => 5, 'models' => 67], 'catalogos completos');
    $after = $repo->findUser('test-admin'); check($before['password_hash'] === $after['password_hash'], 'hash existente intacto');
    $roles = $pdo->query("SELECT r.codigo FROM roles r JOIN usuario_roles ur ON ur.rol_id=r.id JOIN usuarios u ON u.id=ur.usuario_id WHERE u.nombre_usuario='test-admin'")->fetchAll(PDO::FETCH_COLUMN);
    check($roles === ['ADMIN'], 'rol existente no rebajado');
    $logged = callApi($repo, '/auth/login', ['username' => 'legacy-admin-fixture', 'password' => TEST_PASSWORD]);
    check($logged['status'] === 200 && $logged['body']['user']['roles'] === ['ADMIN'], 'login migrado');
    $read = callApi($repo, '/catalogs', [], $logged, ['method' => 'GET']);
    $catalogs = json_decode(json_encode($read['body'], JSON_THROW_ON_ERROR), true);
    check($read['status'] === 200 && count($catalogs['models']) === 67, 'catalogos API');
    $tablet = array_values(array_filter($catalogs['models'], static fn(array $row): bool => $row['name'] === 'LENOVO TAB M10'));
    check(count($tablet) === 1 && $tablet[0]['type'] === 'OTRO', 'tablet en otros');
});
scenario('MariaDB migracion: reintento idempotente y exportacion SQL compatible', function () use ($pdo, $legacyFixture, $importer) {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    $again = $importer->apply($legacyFixture); check($again['alreadyApplied'] === true, 'reintento');
    check((int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn() === $count, 'sin cuentas duplicadas');
    $statement = $pdo->query(file_get_contents(dirname(__DIR__) . '/database/seeds/legacy_catalogs.sql'));
    while ($statement->nextRowset()) {} $statement->closeCursor();
    check((int) $pdo->query('SELECT COUNT(*) FROM modelos')->fetchColumn() === 67, 'SQL no duplica modelos');
    check((int) $pdo->query('SELECT COUNT(*) FROM areas')->fetchColumn() === 28, 'SQL no duplica areas');
    $changed = $legacyFixture; $changed['sourceSha256'] = str_repeat('e', 64);
    try { $importer->apply($changed); check(false, 'misma version con fuente distinta'); } catch (RuntimeException $error) { check($error->getMessage() === 'IMPORT_VERSION_SOURCE_MISMATCH', 'fuente protegida'); }
});
scenario('MariaDB migracion: fallo al auditar revierte todas las nuevas filas', function () use ($pdo, $legacyFixture, $importer) {
    $changed = $legacyFixture; $changed['version'] = 'bd-inv-rollback-fixture';
    $changed['catalogs']['areas'][] = ['code' => 'BDINV_A_9999', 'name' => 'Area de rollback'];
    $changed['users'][] = ['username' => 'legacy-rollback-fixture', 'role' => 'ADMIN', 'hash' => NODE_HASH];
    $users = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    $areas = (int) $pdo->query('SELECT COUNT(*) FROM areas')->fetchColumn();
    $pdo->exec("CREATE TRIGGER test_legacy_audit_failure BEFORE INSERT ON auditoria_eventos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture rollback'");
    try {
        try { $importer->apply($changed); check(false, 'debe fallar auditoria'); } catch (PDOException $error) { check($error->getCode() === '45000', 'fallo esperado'); }
        check((int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn() === $users, 'usuarios revertidos');
        check((int) $pdo->query('SELECT COUNT(*) FROM areas')->fetchColumn() === $areas, 'areas revertidas');
    } finally { $pdo->exec('DROP TRIGGER test_legacy_audit_failure'); }
});

scenario('MariaDB modelos: marca nueva, Unicode, duplicados y auditoria', function () use ($repo, $pdo, $adminSession) {
    $body = ['name' => "Equipo libre / edición 'azul'", 'brand' => 'Marca de prueba nueva', 'type' => 'OTRO'];
    $first = callApi($repo, '/catalogs/models', $body, $adminSession);
    check($first['status'] === 201 && $first['body']->created, 'alta');
    $again = callApi($repo, '/catalogs/models', array_replace($body, ['brand' => 'marca de prueba nueva']), $adminSession);
    check($again['status'] === 200 && !$again['body']->created && $again['body']->model->id === $first['body']->model->id, 'duplicado idempotente');
    check((int) $pdo->query("SELECT COUNT(*) FROM marcas WHERE nombre = 'Marca de prueba nueva'")->fetchColumn() === 1, 'marca unica');
    check((int) $pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion = 'MODELO_CREADO'")->fetchColumn() === 1, 'una auditoria');
    check((int) $pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion = 'CATALOGO_CREADO' AND entidad = 'marcas'")->fetchColumn() === 1,
        'La marca creada junto con el modelo queda auditada una sola vez.');
});
scenario('MariaDB modelos: falla de auditoria revierte modelo y marca; permiso revalidado', function () use ($repo, $pdo, $id) {
    $input = Inventory\ModelInput::parse(['name' => 'Modelo rollback', 'brand' => 'Marca rollback', 'type' => 'PC']);
    $pdo->exec("CREATE TRIGGER test_model_audit_failure BEFORE INSERT ON auditoria_eventos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture rollback'");
    try {
        try { $repo->createModel(new Inventory\UserId($id), $input, str_repeat('f', 32)); check(false, 'debe fallar'); } catch (PDOException $error) { check($error->getCode() === '45000', 'fallo esperado'); }
        check((int) $pdo->query("SELECT COUNT(*) FROM marcas WHERE nombre = 'Marca rollback'")->fetchColumn() === 0, 'marca revertida');
        check((int) $pdo->query("SELECT COUNT(*) FROM modelos WHERE nombre = 'Modelo rollback'")->fetchColumn() === 0, 'modelo revertido');
    } finally { $pdo->exec('DROP TRIGGER test_model_audit_failure'); }
    $pdo->prepare('DELETE FROM usuario_roles WHERE usuario_id = ?')->execute([$id]);
    try {
        try { $repo->createModel(new Inventory\UserId($id), $input, str_repeat('f', 32)); check(false, 'debe rechazar'); } catch (Inventory\HttpFailure $error) { check($error->status === 403, 'rol revalidado'); }
    } finally { $pdo->prepare("INSERT INTO usuario_roles SELECT ?, id FROM roles WHERE codigo = 'ADMIN'")->execute([$id]); }
});
echo "17 escenarios con MariaDB real aprobados.\n";
