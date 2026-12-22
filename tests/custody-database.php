<?php
declare(strict_types=1);
require __DIR__.'/support.php';require __DIR__.'/custody-fixture.php';
if(!getenv('TEST_DB_HOST')){echo "Integración de resguardos pendiente de MariaDB de pruebas.\n";exit;}
if(getenv('TEST_DB_NAME')!=='inventario_test'){throw new RuntimeException('Solo se permite inventario_test.');}
$port=(int)(getenv('TEST_DB_PORT')?:3306);
$pdo=new PDO('mysql:host='.getenv('TEST_DB_HOST').';port='.$port.';dbname=inventario_test;charset=utf8mb4',getenv('TEST_DB_USER'),getenv('TEST_DB_PASS'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$repo=new Inventory\DatabaseRepository(['host'=>getenv('TEST_DB_HOST'),'port'=>$port,'user'=>getenv('TEST_DB_USER'),'password'=>getenv('TEST_DB_PASS'),'database'=>'inventario_test']);
$session=callApi($repo,'/auth/login',['username'=>'modules-admin','password'=>TEST_PASSWORD],null,['ip'=>'127.0.0.99']);check($session['status']===200,'sesión');
$actor=new Inventory\UserId($session['body']['user']['id']);
$fixture=custodyFixture();$price=null;$document=null;
$phone=$pdo->query("SELECT e.id,e.modelo_id,e.actualizado_en FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE t.codigo='TELEFONO' AND e.codigo_inventario='TEL-PRUEBA-01'")->fetch();
$equipment=new Inventory\EntityId((string)$phone['id']);
$body=['date'=>'2026-11-05','amount'=>'6999.50','model'=>'Modelo de prueba','priceId'=>null,'savePrice'=>false,'priceLabel'=>null,'version'=>$phone['actualizado_en']];
function custodyApi(string$method,string$path,array$body=[],array$query=[]):array{global$repo,$session;return callApi($repo,$path,$body,$session,['method'=>$method,'query'=>$query]);}
function custodyJson(array$r,int$status=200):array{check($r['status']===$status,'HTTP esperado '.$status.', llegó '.$r['status']);return json_decode(json_encode($r['body'],JSON_THROW_ON_ERROR),true,32,JSON_THROW_ON_ERROR);}
try{
    scenario('MariaDB resguardos compartidos: cada persona recibe su propio nombre',function()use($repo,$actor,$pdo){
        $id=$pdo->query("SELECT id FROM equipos WHERE codigo_inventario='SHARED-FIXTURE'")->fetchColumn();
        check($id!==false,'equipo compartido de prueba');
        $equipment=new Inventory\EntityId((string)$id);
        $record=$repo->equipment($equipment)->jsonSerialize();
        $request=['date'=>'2026-11-05','amount'=>'100.00','model'=>$record['model'],'priceId'=>null,
            'savePrice'=>false,'priceLabel'=>null,'version'=>$record['version']];
        $fixture=custodyFixture('computo');
        try {
            try { $repo->generateCustody($actor,$equipment,$request,$fixture['template'],'fixture');
                throw new RuntimeException('Se aceptó un resguardo compartido sin persona.');
            } catch (Inventory\HttpFailure $error) { check($error->status===400,'requiere elegir persona'); }
            foreach ($record['responsibles'] as $person) {
                $download=$repo->generateCustody($actor,$equipment,array_replace($request,['assignmentId'=>$person['assignmentId']]),
                    $fixture['template'],'fixture');
                $snapshot=$repo->custodySnapshot(new Inventory\EntityId($download->documentId));
                check($snapshot['equipment']['recipient']===$person['name'],'el documento conserva a la persona elegida');
            }
            $shared=$repo->generateCustody($actor,$equipment,$request+['shared'=>true],$fixture['template'],'fixture-grupo');
            $saved=$repo->custodySnapshot(new Inventory\EntityId($shared->documentId));
            check(array_column($saved['equipment']['signers'],'assignmentId')===array_column($record['responsibles'],'assignmentId'),
                'Una sola instantánea contiene todas las asignaciones vigentes.');
            $groupPath=$fixture['dir'].'/grupo.docx';
            file_put_contents($groupPath,$shared->bytes);
            $archive=new ZipArchive();
            check($archive->open($groupPath)===true,'Word compartido válido.');
            $xml=$archive->getFromName('word/document.xml');
            $archive->close();
            check(substr_count($xml,'<w:sectPr>')===1 && substr_count($xml,'<w:tbl>')===1,'Una sola sección y una tabla de firmas.');
            foreach ($record['responsibles'] as $person) {
                check(str_contains($xml,htmlspecialchars($person['name'],ENT_XML1|ENT_QUOTES,'UTF-8')),'Conserva el nombre de cada firmante.');
            }
            try { $repo->generateCustody($actor,$equipment,array_replace($request,['assignmentId'=>'999999999']),
                    $fixture['template'],'fixture');
                throw new RuntimeException('Se aceptó una asignación ajena.');
            } catch (Inventory\HttpFailure $error) { check($error->status===409,'rechaza asignación inexistente'); }
        } finally { removeCustodyFixture($fixture); }
    });
    scenario('MariaDB precios: alta, duplicados, filtros y edición concurrente',function()use(&$price,$phone){
        $input=['modelId'=>(string)$phone['modelo_id'],'label'=>'Reposición de prueba','amount'=>'6999.50'];
        $price=custodyJson(custodyApi('POST','/prices',$input),201);check($price['amount']==='6999.50','decimal exacto');
        check(custodyApi('POST','/prices',$input)['status']===409,'duplicado controlado');
        $filtered=custodyJson(custodyApi('GET','/prices',[],['modelId'=>(string)$phone['modelo_id']]));check(count(array_filter($filtered,fn($p)=>$p['id']===$price['id']))===1,'filtro');
        $edit=['label'=>$price['label'],'amount'=>'7100.00','active'=>true,'version'=>$price['version']];
        $price=custodyJson(custodyApi('PATCH','/prices/'.$price['id'],$edit));check(custodyApi('PATCH','/prices/'.$price['id'],$edit)['status']===409,'versión obsoleta');
        foreach([['amount'=>10],['amount'=>'-1'],['amount'=>'1.001'],['modelId'=>'999999999']]as$change){check(custodyApi('POST','/prices',array_replace($input,$change))['status']===400,'validación');}
    });
    scenario('MariaDB resguardos: instantánea inmutable y descarga privada idéntica',function()use(&$document,$repo,$actor,$equipment,$body,$fixture,$price,$pdo){
        $record=$repo->equipment($equipment)->jsonSerialize();
        $request=array_replace($body,['priceId'=>$price['id'],'amount'=>$price['amount']]);
        $generated=$repo->generateCustody($actor,$equipment,$request,$fixture['template'],'custody-fixture');
        $list=$repo->custodyList($equipment);$document=$list[0];check($document['amount']==='7100.00','precio capturado');check($generated->documentId===$document['id'],'Id del documento para PDF');
        $download=custodyApi('GET','/custody/'.$document['id']);check($download['status']===200&&$download['body'] instanceof Inventory\DocumentDownload,'respuesta binaria');
        check($download['body']->bytes===$generated->bytes&&$download['headers']['Content-Length']===(string)strlen($generated->bytes),'bytes íntegros');
        check(str_contains($download['headers']['Content-Disposition'],'.docx'),'descarga Word');
        custodyJson(custodyApi('PATCH','/prices/'.$price['id'],['label'=>$price['label'],'amount'=>'999.00','active'=>false,'version'=>$price['version']]));
        check($repo->custodyDownload(new Inventory\EntityId($document['id']))->bytes===$generated->bytes,'catálogo editado no cambia documento');
        $snapshot=custodyJson(custodyApi('GET','/custody/'.$document['id'].'/pdf-data'));check($snapshot['amount']==='7100.00'&&$snapshot['model']==='Modelo de prueba'&&$snapshot['templateHash']===$fixture['data']['sourceSha256'],'PDF usa la instantánea inmutable');
        check($record['responsibleId']!==null&&$record['responsible']!==''&&$snapshot['equipment']['type']==='TELEFONO'&&$snapshot['equipment']['recipient']===$record['responsible'],'responsable del teléfono capturado');
        check($snapshot['equipment']['jobTitle']===$record['area'],'área vigente capturada como puesto');
        $rename=$pdo->prepare('UPDATE responsables SET nombre=? WHERE id=?');
        $rename->execute(['Nombre posterior de prueba',$record['responsibleId']]);
        try {
            check($repo->equipment($equipment)->jsonSerialize()['responsible']==='Nombre posterior de prueba','nombre actualizado en inventario');
            check($repo->custodySnapshot(new Inventory\EntityId($document['id']))===$snapshot,'nombre histórico en el resguardo');
        } finally {
            $rename->execute([$record['responsible'],$record['responsibleId']]);
        }
    });
    scenario('MariaDB resguardos: edita fecha, importe y modelo y regenera el documento',function()use($repo,$actor,$equipment,$body,$fixture,$pdo){
        $request=array_replace($body,['priceId'=>null,'savePrice'=>false,'priceLabel'=>null,'amount'=>'1500.00']);
        $generated=$repo->generateCustody($actor,$equipment,$request,$fixture['template'],'editar-fixture');
        $id=new Inventory\EntityId($generated->documentId);
        $archive=(bool)$pdo->query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='resguardos' AND COLUMN_NAME='pdf_sha256'")->fetchColumn();
        if($archive){$pdo->prepare('UPDATE resguardos SET pdf=?,pdf_sha256=UNHEX(SHA2(?,256)) WHERE id=?')->execute(['%PDF-viejo','%PDF-viejo',$id->value]);}
        $edited=$repo->editCustody($actor,$id,['date'=>'2026-03-04','amount'=>'1800.50','model'=>'Modelo corregido'],$fixture['template'],'editar-resguardo');
        check($edited['amount']==='1800.50'&&$edited['model']==='Modelo corregido'&&$edited['date']==='2026-03-04','cambios guardados');
        $row=$pdo->query('SELECT archivo_sha256,archivo'.($archive?',pdf,pdf_sha256':'').' FROM resguardos WHERE id='.(int)$id->value)->fetch();
        if($archive){check($row['pdf']===null&&$row['pdf_sha256']===null,'el PDF anterior se invalida');}
        check(hash_equals($row['archivo_sha256'],hash('sha256',$row['archivo'])),'Word regenerado íntegro');
        check($repo->custodyDownload($id)->bytes!==$generated->bytes,'el Word cambió');
        check((int)$pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion='RESGUARDO_EDITADO'")->fetchColumn()>=1,'auditoría');
        try{$repo->editCustody($actor,$id,['date'=>'2026-03-04','amount'=>'1','model'=>'X','extra'=>1],$fixture['template'],'editar-extra');throw new RuntimeException('campo extra aceptado');}catch(Inventory\HttpFailure $e){check($e->status===400,'rechaza campos extra');}
    });
    scenario('MariaDB resguardos: rechaza precio desactivado, precio alterado, versión y modelo ajeno',function()use($repo,$actor,$equipment,$body,$fixture,$price,$pdo){
        $count=(int)$pdo->query('SELECT COUNT(*) FROM resguardos')->fetchColumn();
        foreach([['priceId'=>$price['id'],'amount'=>'7100'],['version'=>'2000-01-01 00:00:00.000000']]as$change){try{$repo->generateCustody($actor,$equipment,array_replace($body,$change),$fixture['template'],'fixture');throw new RuntimeException('aceptado');}catch(Inventory\HttpFailure $e){check($e->status===409,'conflicto');}}
        check((int)$pdo->query('SELECT COUNT(*) FROM resguardos')->fetchColumn()===$count,'sin documentos parciales');
        $active=custodyJson(custodyApi('POST','/prices',['modelId'=>(string)$pdo->query('SELECT modelo_id FROM equipos WHERE id='.(int)$equipment->value)->fetchColumn(),'label'=>'Precio activo para validación','amount'=>'100.00']),201);
        try{$repo->generateCustody($actor,$equipment,array_replace($body,['priceId'=>$active['id'],'amount'=>'0.01']),$fixture['template'],'fixture');throw new RuntimeException('precio alterado aceptado');}catch(Inventory\HttpFailure $e){check($e->status===409,'importe alterado');}
        $other=$pdo->query("SELECT e.id,e.actualizado_en FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE t.codigo='LAPTOP' LIMIT 1")->fetch();
        $otherPrice=custodyJson(custodyApi('POST','/prices',['modelId'=>(string)$pdo->query('SELECT modelo_id FROM equipos WHERE id='.(int)$other['id'])->fetchColumn(),'label'=>'Precio de modelo ajeno','amount'=>'6999.50']),201);
        try{$repo->generateCustody($actor,$equipment,array_replace($body,['priceId'=>$otherPrice['id']]),$fixture['template'],'fixture');throw new RuntimeException('modelo ajeno aceptado');}catch(Inventory\HttpFailure $e){check($e->status===409,'modelo ajeno');}
    });
    scenario('MariaDB resguardos: precio manual reutilizable y rollback de precio/documento si falla auditoría',function()use($repo,$actor,$equipment,$body,$fixture,$pdo){
        $request=array_replace($body,['amount'=>'1234.56','savePrice'=>true,'priceLabel'=>'Manual de prueba']);
        $repo->generateCustody($actor,$equipment,$request,$fixture['template'],'fixture');$repo->generateCustody($actor,$equipment,$request,$fixture['template'],'fixture');
        check((int)$pdo->query("SELECT COUNT(*) FROM precios_modelo WHERE etiqueta='Manual de prueba'")->fetchColumn()===1,'precio manual único');
        $counts=[];foreach(['precios_modelo','resguardos','auditoria_eventos']as$t)$counts[$t]=(int)$pdo->query('SELECT COUNT(*) FROM '.$t)->fetchColumn();
        $pdo->exec("CREATE TRIGGER custody_audit_failure BEFORE INSERT ON auditoria_eventos FOR EACH ROW BEGIN IF NEW.accion='RESGUARDO_GENERADO' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fixture rollback'; END IF; END");
        try{try{$repo->generateCustody($actor,$equipment,array_replace($request,['priceLabel'=>'Rollback de prueba']),$fixture['template'],'fixture');throw new RuntimeException('sin rollback');}catch(PDOException){foreach($counts as$t=>$n)check((int)$pdo->query('SELECT COUNT(*) FROM '.$t)->fetchColumn()===$n,'rollback '.$t);}}
        finally{$pdo->exec('DROP TRIGGER custody_audit_failure');}
    });
    scenario('MariaDB cómputo: precios por moneda, datos inmutables y compatibilidad con documentos anteriores',function()use($repo,$actor,$pdo){
        $f=custodyFixture('computo');try{
            $row=$pdo->query("SELECT e.id,e.modelo_id FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE t.codigo='LAPTOP' LIMIT 1")->fetch();
            $id=new Inventory\EntityId((string)$row['id']);
            $pdo->prepare('UPDATE equipos SET nombre_equipo=?,descripcion=? WHERE id=?')->execute(['PC-SNAPSHOT','Especificaciones registradas',$id->value]);
            $record=$repo->equipment($id);$data=$record->jsonSerialize();
            $input=['modelId'=>(string)$row['modelo_id'],'label'=>'Precio por moneda','amount'=>'1645.28','currency'=>'USD'];
            $usd=custodyJson(custodyApi('POST','/prices',$input),201);check($usd['currency']==='USD','USD guardado');
            $mxn=custodyJson(custodyApi('POST','/prices',array_replace($input,['currency'=>'MXN'])),201);check($mxn['id']!==$usd['id'],'misma cifra con moneda distinta');
            check(custodyApi('POST','/prices',array_replace($input,['currency'=>'EUR']))['status']===400,'moneda desconocida');
            $request=['date'=>'2026-11-05','amount'=>'1645.28','model'=>$data['model'],'priceId'=>$usd['id'],'savePrice'=>false,'priceLabel'=>null,'version'=>$record->version()];
            try{$repo->generateCustody($actor,$id,array_replace($request,['priceId'=>$mxn['id']]),$f['template'],'fixture');throw new RuntimeException('mezcla aceptada');}catch(Inventory\HttpFailure$e){check($e->status===409,'no mezclar MXN y USD');}
            $generated=$repo->generateCustody($actor,$id,$request,$f['template'],'fixture');$doc=new Inventory\EntityId($generated->documentId);
            $snapshot=$repo->custodySnapshot($doc);check($snapshot['currency']==='USD'&&$snapshot['amount']==='1645.28','sin conversión');
            check($snapshot['equipment']['hostname']==='PC-SNAPSHOT'&&$snapshot['equipment']['specifications']==='Especificaciones registradas','datos seleccionados');
            check($snapshot['equipment']['recipient']===($data['responsible']??''),'responsable real');
            $pdo->prepare('UPDATE equipos SET nombre_equipo=?,descripcion=? WHERE id=?')->execute(['PC-CAMBIADO','Datos modificados después',$id->value]);
            check($repo->custodySnapshot($doc)===$snapshot&&$repo->custodyDownload($doc)->bytes===$generated->bytes,'equipo editado conserva Word y PDF');
            $pdo->prepare("UPDATE resguardos SET datos_equipo=JSON_SET(datos_equipo, '$.condition', ?) WHERE id=?")
                ->execute(['Estado anterior: 1 (sin reinterpretar).',$doc->value]);
            $migration = $pdo->query(file_get_contents(dirname(__DIR__).'/database/migrations/010_texto_estatus_legado.sql'));
            while ($migration->nextRowset()) {}
            $migration->closeCursor();
            $corrected = $repo->custodySnapshot($doc);
            $snapshot['equipment']['condition'] = 'Operativo';
            check($corrected===$snapshot && $repo->custodyDownload($doc)->bytes===$generated->bytes,
                'Depura la condición de los datos PDF y conserva el Word archivado.');
            $legacy=$pdo->query("SELECT id FROM resguardos WHERE moneda='MXN' LIMIT 1")->fetchColumn();
            $pdo->prepare('UPDATE resguardos SET precio_monto=NULL,datos_equipo=NULL WHERE id=?')->execute([$legacy]);
            $old=$repo->custodySnapshot(new Inventory\EntityId((string)$legacy));check($old['currency']==='MXN'&&$old['amount']!==''&&$old['equipment']===null,'lectura de resguardo histórico');
        }finally{removeCustodyFixture($f);}
    });
}finally{removeCustodyFixture($fixture);}
echo "5 escenarios de precios y resguardos con MariaDB aprobados.\n";
