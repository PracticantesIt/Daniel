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
scenario('Resumen diario: solo cifras con pendientes y sin correo vacío',function(){
    $empty=['unsignedCustodies'=>0,'unsignedOverWeek'=>0,'licensesDue'=>0,'licensesExpired'=>0,'withoutPayroll'=>null,'agingEquipment'=>0];
    check(Inventory\attentionDigestMessage($empty,'https://ejemplo.mx/app/')===null,'Sin pendientes no se arma el correo.');
    $message=Inventory\attentionDigestMessage(['unsignedCustodies'=>3,'unsignedOverWeek'=>2,'licensesDue'=>1,'licensesExpired'=>0,
        'withoutPayroll'=>null,'agingEquipment'=>0],'https://ejemplo.mx/app/');
    $text=base64_decode(str_replace("\r\n",'',$message['content']));
    check(str_contains($text,'Resguardos sin firmar: 3 (2 con más de 7 días)') && str_contains($text,'Licencias por vencer en 90 días: 1')
        && str_contains($text,'https://ejemplo.mx/app/#licencias') && !str_contains($text,'vencidas') && !str_contains($text,'nómina'),
        'El resumen lista solo los pendientes y enlaza a su sección.');
    check(str_starts_with($message['subject'],'=?UTF-8?B?') && $message['headers']['Content-Transfer-Encoding']==='base64','El correo viaja en UTF-8.');
});
echo "3 escenarios de módulos y tipos aprobados.\n";
