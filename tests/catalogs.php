<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
require dirname(__DIR__) . '/api/private/src/LegacyImport.php';

final class CatalogMemoryRepository extends MemoryRepository implements Inventory\CatalogWriter
{
    public int $writes = 0;
    public function createModel(Inventory\UserId $actor, Inventory\ModelInput $input, string $requestId): Inventory\ModelCreated
    {
        $this->writes++;
        return new Inventory\ModelCreated(new Inventory\CatalogModel('2', $input->name, $input->brand, '1', $input->type, true), true);
    }
    public function catalogs(): Inventory\CatalogCollection
    {
        return new Inventory\CatalogCollection([new Inventory\CatalogModel('9007199254740993', 'LENOVO TAB M10', 'Lenovo', '1', Inventory\EquipmentType::Other, true)],
            [new Inventory\CatalogOption('1', 'Lenovo', null, true)], [], []);
    }
}
scenario('Catalogos: consulta autenticada para los roles existentes y sin contrasenas', function () {
    $repo = new CatalogMemoryRepository();
    check(callApi($repo, '/catalogs', [], null, ['method' => 'GET'])['status'] === 401, 'anonimo');
    $session = login($repo);
    foreach (['ADMIN', 'TECNICO', 'LECTOR'] as $role) {
        $repo->user['roles'] = [$role];
        $response = callApi($repo, '/catalogs', [], $session, ['method' => 'GET']);
        check($response['status'] === 200, 'rol autorizado');
        $json = json_encode($response['body'], JSON_THROW_ON_ERROR);
        check(str_contains($json, '"type":"OTRO"') && str_contains($json, '"id":"9007199254740993"') && !str_contains($json, 'password'), 'DTO preciso');
    }
});
scenario('Importador: rechaza roles ajenos, referencias rotas y contrasenas en texto plano', function () {
    $catalogs = ['areas' => [], 'locations' => [], 'brands' => ['HP'], 'models' => [['name' => 'HP PRUEBA', 'brand' => 'HP', 'type' => 'PC']]];
    $data = ['version' => 'bd-inv-fixture-v1', 'sourceSha256' => str_repeat('a', 64), 'catalogs' => $catalogs,
        'users' => [['username' => 'fixture', 'role' => 'ADMIN', 'hash' => NODE_HASH]]];
    Inventory\LegacyImport::validate($data);
    $changes = [];
    $changed = $data; $changed['users'][0]['password'] = 'No guardar'; $changes[] = $changed;
    $changed = $data; $changed['users'][0]['role'] = 'ROOT'; $changes[] = $changed;
    $changed = $data; $changed['users'][0]['username'] = './invalido'; $changes[] = $changed;
    $changed = $data; $changed['catalogs']['models'][0]['brand'] = 'Sin referencia'; $changes[] = $changed;
    $changed = $data; $changed['catalogs']['models'][0]['type'] = 'NO_EXISTE'; $changes[] = $changed;
    $changed = $data; $changed['catalogs']['areas'] = [['code' => 'x; DROP TABLE usuarios', 'name' => 'Prueba']]; $changes[] = $changed;
    foreach ($changes as $invalid) {
        try { Inventory\LegacyImport::validate($invalid); check(false, 'debe rechazar'); } catch (InvalidArgumentException $error) { check(true, 'rechazado'); }
    }
});
scenario('Modelos: alta libre con Unicode y marca nueva; permisos, CSRF y campos estrictos', function () {
    $repo = new CatalogMemoryRepository(); $session = login($repo);
    $body = ['name' => '  Modelo libre / versión 2  ', 'brand' => 'Nueva marca', 'type' => 'OTRO'];
    check(callApi($repo, '/catalogs/models', $body)['status'] === 401, 'anonimo');
    $repo->user['roles'] = ['LECTOR'];
    check(callApi($repo, '/catalogs/models', $body, $session)['status'] === 403, 'lector');
    foreach (['ADMIN', 'TECNICO'] as $role) {
        $repo->user['roles'] = [$role];
        check(callApi($repo, '/catalogs/models', $body, $session, ['headers' => ['x-csrf-token' => 'incorrecto']])['status'] === 403, 'CSRF');
        $response = callApi($repo, '/catalogs/models', $body, $session);
        check($response['status'] === 201 && $response['body']->model->name === 'Modelo libre / versión 2', 'texto libre');
    }
    $changes = [['name' => '   '], ['brand' => str_repeat('á', 101)], ['name' => str_repeat('á', 151)], ['type' => 'ROOT'], ['brand' => "Marca\ncontrol"], ['name' => []], ['actor' => '7']];
    foreach ($changes as $change) { check(callApi($repo, '/catalogs/models', array_replace($body, $change), $session)['status'] === 400, 'validacion'); }
    check($repo->writes === 2, 'solo altas autorizadas');
});
echo "3 escenarios de catalogos e importacion aprobados.\n";
