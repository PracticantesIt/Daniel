<?php
declare(strict_types=1);
if (getenv('TEST_DB_NAME')!=='inventario_test' || !isset($argv[1])) { exit(2); }
define('INVENTARIO_BOOTSTRAPPED',true);
require dirname(__DIR__).'/api/private/src/Repository.php';
require dirname(__DIR__).'/api/private/src/Auth.php';
$repo=new Inventory\DatabaseRepository(['host'=>getenv('TEST_DB_HOST'),'port'=>(int)(getenv('TEST_DB_PORT')?:3306),'user'=>getenv('TEST_DB_USER'),'password'=>getenv('TEST_DB_PASS'),'database'=>'inventario_test']);
$body=json_decode(base64_decode($argv[1],true),false,32,JSON_THROW_ON_ERROR);
$actor=$repo->findUser('modules-admin');
if(!$actor)exit(3);
$result=$repo->saveEquipment(new Inventory\UserId((string)$actor['id']),null,Inventory\EquipmentInput::parse(get_object_vars($body),false),str_repeat('c',32));
echo json_encode(['id'=>$result['item']->id(),'created'=>$result['created']],JSON_THROW_ON_ERROR);
