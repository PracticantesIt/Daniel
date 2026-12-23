<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
require dirname(__DIR__) . '/api/private/src/InventoryDatabase.php';

scenario('PHP verifica un hash Argon2id producido en Node.js', function () {
    check(password_verify(TEST_PASSWORD, NODE_HASH), 'hash interoperable');
    check(!password_verify(strtolower(TEST_PASSWORD), NODE_HASH), 'sensible a mayusculas');
    $hash = Inventory\createPassword(TEST_PASSWORD);
    check(str_starts_with($hash, '$argon2id$v=19$m=65536,t=3,p=1$') && password_verify(TEST_PASSWORD, $hash), 'hash nuevo');
});
scenario('login, perfil, cookie y almacenamiento del hash del token', function () {
    $repo = new MemoryRepository(); $response = login($repo);
    check($response['status'] === 200 && $response['body']['user']['roles'] === ['ADMIN'], 'login');
    check(!str_contains(json_encode($response), 'password_hash'), 'hash privado');
    foreach (['HttpOnly', 'SameSite=Strict', 'Path=/Daniel/inventarioIt/', 'Max-Age=34560000;'] as $part) { check(str_contains($response['headers']['Set-Cookie'], $part), $part); }
    check(isset($repo->sessions[hash('sha256', token($response))]) && !isset($repo->sessions[token($response)]), 'token hasheado');
    $profile = callApi($repo, '/auth/me', [], $response);
    check($profile['status'] === 200 && $profile['body']['csrfToken'] === $response['body']['csrfToken'], 'perfil');
    check(token($profile) === token($response) && !isset($profile['headers']['X-Session-Expires-In']), 'Misma sesión, sin temporizador de salida.');
});
scenario('produccion usa cookie Secure y permite origen derivado sin configurar dominio', function () {
    $repo = new MemoryRepository(); $settings = config(true); $settings['origin'] = null;
    $response = login($repo, null, $settings);
    check($response['status'] === 200 && str_contains($response['headers']['Set-Cookie'], '; Secure;'), 'cookie segura');
    check(str_starts_with($response['headers']['Set-Cookie'], '__Secure-grammer_session='), 'nombre protegido');
    $bad = callApi($repo, '/auth/login', [], null, ['headers' => ['origin' => 'http://inventario.example']], $settings);
    check($bad['status'] === 403, 'no admite origen HTTP');
});
scenario('Bases: URL, cookie y secreto separados sin retorno automático a Base vieja',function () {
    $old = config(true) + ['db'=>['database'=>'inventario_viejo','user'=>'lector_viejo']];
    $new = config(true) + ['db'=>['database'=>'inventario_nuevo','user'=>'lector_nuevo']];
    $new['session_secret'] = str_repeat('nueva-',12);
    [$oldPath,$oldConfig] = Inventory\inventoryDatabase('/auth/me',$old,static function () {
        throw new RuntimeException('La base anterior no necesita leer la nueva.');
    });
    [$path,$config] = Inventory\inventoryDatabase('/nueva/auth/me',$old,static fn(): array=>$new);
    check($oldPath==='/auth/me' && $oldConfig===$old && $path==='/auth/me' && $config['db']['database']==='inventario_nuevo',
        'Cada ruta apunta a su propia conexión.');
    check(str_contains(Inventory\cookieHeader($config,'fixture'),'grammer_session_nueva=fixture; Path=/Daniel/inventarioIt/api/nueva/'),
        'Cookie nueva con otro nombre y alcance.');
    check(Inventory\csrf($config,'fixture')!==Inventory\csrf($old,'fixture'),'Separación de CSRF.');
    $repo = new MemoryRepository();
    $session = login($repo,null,$old);
    check(callApi($repo,'/auth/me',[],null,['cookies'=>[Inventory\cookieName($old)=>token($session)]],$config)['status']===401,
        'La sesión vieja no autentica una operación nueva.');
    foreach ([$old,null] as $invalid) {
        try { Inventory\inventoryDatabase('/nueva/auth/me',$old,static fn()=>$invalid); check(false,'La base no se puede reutilizar.'); }
        catch (Inventory\HttpFailure $error) { check($error->status===503,'Error explícito de configuración.'); }
    }
});
scenario('credenciales incorrectas, usuario desconocido y cuentas bloqueadas tienen error generico', function () {
    $repo = new MemoryRepository();
    $responses = [callApi($repo, '/auth/login', ['username' => 'test-admin', 'password' => 'incorrecta']), callApi($repo, '/auth/login', ['username' => 'nadie', 'password' => TEST_PASSWORD])];
    $repo->user['activo'] = 0; $responses[] = login($repo);
    $repo->user['activo'] = 1; $repo->user['bloqueado'] = 1; $responses[] = login($repo);
    foreach ($responses as $response) { check($response['status'] === 401 && $response['body'] === ['message' => 'Usuario o contraseña incorrectos.'] && !isset($response['headers']['Set-Cookie']), 'credencial rechazada'); }
});
scenario('origen externo o ausente, formularios y JSON invalido se rechazan', function () {
    $repo = new MemoryRepository();
    foreach (['', 'https://otro.example'] as $origin) { check(callApi($repo, '/auth/login', [], null, ['headers' => ['origin' => $origin]])['status'] === 403, 'origen'); }
    check(callApi($repo, '/auth/login', [], null, ['headers' => ['content-type' => 'application/x-www-form-urlencoded']])['status'] === 415, 'formulario');
    foreach (['{', '[]', 'null'] as $body) { check(callApi($repo, '/auth/login', [], null, ['body' => $body])['status'] === 400, 'JSON'); }
});
scenario('perfil protegido y tokens manipulados o revocados no acceden', function () {
    $repo = new MemoryRepository();
    check(callApi($repo, '/auth/me')['status'] === 401, 'sin sesion');
    check(callApi($repo, '/auth/me', [], null, ['cookies' => ['grammer_session' => 'invalid']])['status'] === 401, 'token invalido');
    $response = login($repo); $repo->sessions = [];
    check(callApi($repo, '/auth/me', [], $response)['status'] === 401, 'revocada');
});
scenario('logout requiere CSRF y revoca la sesion', function () {
    $repo = new MemoryRepository(); $response = login($repo);
    check(callApi($repo, '/auth/logout', [], $response, ['headers' => ['x-csrf-token' => 'incorrecto']])['status'] === 403, 'CSRF');
    check(callApi($repo, '/auth/logout', [], $response)['status'] === 204, 'logout');
    check(callApi($repo, '/auth/me', [], $response)['status'] === 401, 'sesion eliminada');
});
scenario('otro login rota el token y una cuenta cambiada no inicia sesion', function () {
    $repo = new MemoryRepository(); $first = login($repo); $second = login($repo, $first);
    check(token($first) !== token($second) && $first['body']['csrfToken'] !== $second['body']['csrfToken'], 'rotacion');
    check(callApi($repo, '/auth/me', [], $first)['status'] === 401, 'sesion anterior');
    $repo->changedDuringLogin = true; check(login($repo)['status'] === 401, 'revalidacion');
});
scenario('cambio de contraseña valida la actual y revoca todas las sesiones', function () {
    $repo = new MemoryRepository(); $first = login($repo); $second = login($repo);
    $next = 'Nueva123';
    check(callApi($repo, '/auth/password', ['currentPassword' => 'incorrecta', 'newPassword' => $next], $first)['status'] === 400, 'actual incorrecta');
    check(callApi($repo, '/auth/password', ['currentPassword' => TEST_PASSWORD, 'newPassword' => 'Nueva12'], $first)['status'] === 400, 'rechaza siete caracteres');
    $extra = callApi($repo, '/auth/password', ['currentPassword' => TEST_PASSWORD, 'newPassword' => $next, 'otro' => 'x'], $first);
    check($extra['status'] === 400 && $extra['body']['message'] === 'Solicitud inválida.', 'Un campo extra no se confunde con una contraseña corta.');
    check(callApi($repo, '/auth/password', ['currentPassword' => TEST_PASSWORD, 'newPassword' => $next], $first)['status'] === 200, 'cambio');
    check(password_verify($next, $repo->user['password_hash']), 'hash nuevo');
    foreach ([$first, $second] as $session) { check(callApi($repo, '/auth/me', [], $session)['status'] === 401, 'revocacion total'); }
});
scenario('los limites son persistentes por cuenta e IP', function () {
    $repo = new MemoryRepository();
    for ($i = 0; $i < 10; $i++) { check(callApi($repo, '/auth/login', ['username' => 'test-admin', 'password' => 'fallo'])['status'] === 401, 'intento'); }
    $blocked = login($repo); check($blocked['status'] === 429 && (int) $blocked['headers']['Retry-After'] > 0, 'limite cuenta');
    $repo = new MemoryRepository();
    for ($i = 0; $i < 30; $i++) { callApi($repo, '/auth/login'); }
    check(login($repo)['status'] === 429, 'limite IP');
});
scenario('tamaño, campos adicionales e inyeccion se rechazan', function () {
    $repo = new MemoryRepository();
    check(callApi($repo, '/auth/login', [], null, ['body' => str_repeat('a', 17000)])['status'] === 413, 'tamaño');
    check(callApi($repo, '/auth/login', ['username' => 'test-admin', 'password' => TEST_PASSWORD, 'rol' => 'ADMIN'])['status'] === 400, 'campo inesperado');
    check(callApi($repo, '/auth/login', ['username' => "' OR 1=1 --", 'password' => TEST_PASSWORD])['status'] === 400, 'inyeccion');
});
scenario('fallos de base se devuelven sin SQL, claves ni detalles internos', function () {
    $repo = new MemoryRepository(); $repo->fail = true;
    $response = login($repo);
    check($response['status'] === 503 && !str_contains(json_encode($response), 'secreto'), 'error limpio');
    check(callApi($repo, '/health')['status'] === 503, 'health detecta base no disponible');
});
echo "12 escenarios de autenticacion PHP aprobados.\n";
