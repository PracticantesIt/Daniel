<?php
declare(strict_types=1);
if (getenv('TEST_DB_NAME') !== 'inventario_test' || count($argv) !== 3) { exit(2); }
require __DIR__.'/support.php';
$repo = new Inventory\DatabaseRepository([
    'host'=>getenv('TEST_DB_HOST'),'port'=>(int)(getenv('TEST_DB_PORT') ?: 3306),'user'=>getenv('TEST_DB_USER'),
    'password'=>getenv('TEST_DB_PASS'),'database'=>'inventario_test',
]);
$actor = $repo->findUser('modules-admin');
if (!$actor) { exit(3); }
try {
    $repo->assignLicense(new Inventory\UserId((string)$actor['id']),new Inventory\EntityId($argv[1]),
        new Inventory\EntityId($argv[2]),'PERSONA','Folio simultáneo de prueba',str_repeat('c',32));
    echo 201;
} catch (Inventory\HttpFailure $error) {
    echo $error->status;
}
