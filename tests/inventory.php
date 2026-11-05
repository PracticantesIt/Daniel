<?php
declare(strict_types=1);
require __DIR__.'/support.php';
scenario('Módulos: autenticación, lector y CSRF antes de cualquier cambio',function(){
    $repo=new MemoryRepository();$session=login($repo);
    foreach(['/equipment','/equipment/options','/dashboard','/history','/knowledge','/knowledge/categories'] as $path){check(callApi($repo,$path,[],null,['method'=>'GET'])['status']===401,'anónimo');}
    $repo->user['roles']=['LECTOR'];
    foreach(['/equipment','/equipment/1/retire','/knowledge','/knowledge/categories','/catalogs/areas'] as $path){check(callApi($repo,$path,[],$session)['status']===403,'lector sin escritura');}
    $repo->user['roles']=['ADMIN'];
    foreach(['/equipment','/knowledge','/catalogs/areas'] as $path){check(callApi($repo,$path,[],$session,['headers'=>['x-csrf-token'=>'incorrecto']])['status']===403,'CSRF');}
});
scenario('Tipos: IDs sin pérdida de precisión y límites de BIGINT',function(){
    check((new Inventory\EntityId('9007199254740993'))->value==='9007199254740993','entero grande');
    foreach(['0','-1','1.5','1 OR 1=1','18446744073709551616'] as $bad){try{new Inventory\EntityId($bad);check(false,'rechazar ID');}catch(Inventory\HttpFailure $e){check($e->status===400,'ID inválido');}}
    check(Inventory\publicAudit(['id'=>9007199254740993,'password_hash'=>'no publicar'])===['id'=>'9007199254740993','password_hash'=>'[Protegido]'],'auditoría precisa y protegida');
});
echo "2 escenarios de módulos y tipos aprobados.\n";
