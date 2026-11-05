<?php
declare(strict_types=1);
require __DIR__ . '/support.php';

final class AdminMemoryRepository extends MemoryRepository implements Inventory\AdminRepository
{
    public int $created = 0;
    public string $lastHash = '';
    public function listAdmins(string $search, string $state, int $page): Inventory\AdminPage
    {
        return new Inventory\AdminPage([], 0, $page, 20);
    }
    public function createAdmin(Inventory\UserId $actor, Inventory\AdminInput $input, string $hash, string $requestId): Inventory\AdminRecord
    {
        $this->created++; $this->lastHash = $hash;
        return new Inventory\AdminRecord(new Inventory\UserId('9007199254740993'), $input->username, $input->email,
            $input->active, '2026-11-05 10:00:00.000001', null, '2026-11-05 10:00:00.000001');
    }
    public function updateAdmin(Inventory\UserId $actor, Inventory\UserId $target, Inventory\AdminInput $input, string $requestId): Inventory\AdminRecord
    {
        return new Inventory\AdminRecord($target, $input->username, $input->email, $input->active,
            '2026-11-05 10:00:00.000001', null, '2026-11-05 10:00:01.000001');
    }
}
function adminRequest(Inventory\AuthRepository $repo, ?array $session, string $method = 'GET', string $path = '/admins', array $body = [], array $query = [], array $overrides = []): array
{
    return callApi($repo, $path, $body, $session, array_replace_recursive(['method' => $method, 'query' => $query], $overrides));
}
function newAdminBody(): array { return ['username' => 'new-admin', 'email' => null, 'active' => true, 'password' => 'Admin123']; }

scenario('Admins: exige sesion y rol ADMIN en cada solicitud', function () {
    $repo = new AdminMemoryRepository();
    check(adminRequest($repo, null)['status'] === 401, 'anonimo rechazado');
    $session = login($repo);
    foreach (['LECTOR', 'TECNICO'] as $role) {
        $repo->user['roles'] = [$role];
        check(adminRequest($repo, $session)['status'] === 403, 'lectura por rol');
        check(adminRequest($repo, $session, 'POST', '/admins', newAdminBody())['status'] === 403, 'escritura por rol');
    }
    check($repo->created === 0, 'sin altas no autorizadas');
});
scenario('Admins: CSRF obligatorio y contrasena de ocho caracteres almacenada con Argon2id', function () {
    $repo = new AdminMemoryRepository(); $session = login($repo);
    check(adminRequest($repo, $session, 'POST', '/admins', newAdminBody(), [], ['headers' => ['x-csrf-token' => '']])['status'] === 403, 'csrf');
    check($repo->created === 0, 'no modifica sin csrf');
    $response = adminRequest($repo, $session, 'POST', '/admins', newAdminBody());
    check($response['status'] === 201 && $response['body'] instanceof Inventory\AdminRecord, 'alta tipada');
    check(password_verify('Admin123', $repo->lastHash) && str_starts_with($repo->lastHash, '$argon2id$'), 'hash');
    $json = json_encode($response, JSON_THROW_ON_ERROR);
    check(!str_contains($json, 'Admin123') && !str_contains($json, '$argon2id$'), 'sin secretos en respuesta');
    check(str_contains($json, '"id":"9007199254740993"'), 'id sin perdida de precision');
});
scenario('Admins: valida tipos, correo, usuario y campos para impedir asignacion masiva', function () {
    $repo = new AdminMemoryRepository(); $session = login($repo); $body = newAdminBody();
    foreach ([['active' => '1'], ['active' => 1], ['password' => 'Admin12'], ['username' => "x' OR 1=1 --"], ['email' => 'no-email'], ['roles' => ['ADMIN']]] as $change) {
        check(adminRequest($repo, $session, 'POST', '/admins', array_replace($body, $change))['status'] === 400, 'entrada rechazada');
    }
    check($repo->created === 0, 'no modifica entrada invalida');
    $repo->fail = true;
    check(!str_contains(json_encode(adminRequest($repo, $session)), 'SQL secreto'), 'sin detalles privados');
});
scenario('Admins: paginacion entera y filtros limitados', function () {
    $repo = new AdminMemoryRepository(); $session = login($repo);
    $response = adminRequest($repo, $session, 'GET', '/admins', [], ['q' => 'admin', 'state' => 'active', 'page' => '2']);
    check($response['status'] === 200 && $response['body']->page === 2 && $response['body']->pageSize === 20, 'paginacion tipada');
    foreach ([['page' => '0'], ['page' => '1e2'], ['page' => ['1']], ['state' => ['active']], ['q' => str_repeat('x', 129)], ['order' => 'password_hash']] as $query) {
        check(adminRequest($repo, $session, 'GET', '/admins', [], $query)['status'] === 400, 'filtro invalido');
    }
});
scenario('Admins: IDs BIGINT validados y borrado fisico no disponible', function () {
    foreach (['1', '9007199254740993', '18446744073709551615'] as $value) { check((new Inventory\UserId($value))->value === $value, 'id exacto'); }
    foreach (['0', '-1', '01', '1.0', '1e3', '18446744073709551616'] as $value) {
        try { new Inventory\UserId($value); check(false, 'id debe fallar'); } catch (Inventory\HttpFailure $error) { check($error->status === 400, 'id rechazado'); }
    }
    $repo = new AdminMemoryRepository(); $session = login($repo);
    check(adminRequest($repo, $session, 'DELETE', '/admins/1')['status'] === 404, 'sin borrado fisico');
});
echo "5 escenarios de administracion y permisos aprobados.\n";
