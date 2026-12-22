<?php
declare(strict_types=1);
require __DIR__.'/support.php';
if (!getenv('TEST_DB_HOST')) { echo "Integración de módulos pendiente de MariaDB de pruebas.\n"; exit; }
if (getenv('TEST_DB_NAME')!=='inventario_test') { throw new RuntimeException('Solo se permite inventario_test.'); }
$port=(int)(getenv('TEST_DB_PORT')?:3306);
$pdo=new PDO('mysql:host='.getenv('TEST_DB_HOST').';port='.$port.';dbname=inventario_test;charset=utf8mb4',getenv('TEST_DB_USER'),getenv('TEST_DB_PASS'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$sharedMigration=$pdo->query(file_get_contents(dirname(__DIR__).'/database/migrations/013_responsables_compartidos.sql'));
while ($sharedMigration->nextRowset()) {}
$sharedMigration->closeCursor();
$repo=new Inventory\DatabaseRepository(['host'=>getenv('TEST_DB_HOST'),'port'=>$port,'user'=>getenv('TEST_DB_USER'),'password'=>getenv('TEST_DB_PASS'),'database'=>'inventario_test']);
$sessions=[];$actors=[];
foreach(['ADMIN'=>'modules-admin','TECNICO'=>'modules-tech','LECTOR'=>'modules-reader'] as $role=>$name){
    $pdo->prepare('INSERT INTO usuarios (nombre_usuario,password_hash) VALUES (?,?)')->execute([$name,NODE_HASH]);$actors[$role]=(string)$pdo->lastInsertId();
    $pdo->prepare('INSERT INTO usuario_roles SELECT ?,id FROM roles WHERE codigo=?')->execute([$actors[$role],$role]);
    $sessions[$role]=callApi($repo,'/auth/login',['username'=>$name,'password'=>TEST_PASSWORD],null,['ip'=>'127.0.0.88']);check($sessions[$role]['status']===200,'login de fixture');
}
function moduleApi(string $method,string $path,array $body=[],string $role='ADMIN',array $query=[]):array{
    global $repo,$sessions;return callApi($repo,$path,$body,$sessions[$role],['method'=>$method,'query'=>$query,'ip'=>'127.0.0.88']);
}
function moduleData(array $response,int $status=200):array{
    check($response['status']===$status,'HTTP '.$status.' esperado; llegó '.$response['status'].' '.json_encode($response['body'],JSON_UNESCAPED_UNICODE));
    return json_decode(json_encode($response['body'],JSON_THROW_ON_ERROR),true,64,JSON_THROW_ON_ERROR);
}
function equipmentBody(string $type='LAPTOP',array $changes=[]):array{
    global $repo; $options=$repo->equipmentOptions();
    $model=array_values(array_filter($options['catalogs']->models,static fn(Inventory\CatalogModel $m):bool=>$m->type->value===$type&&$m->active))[0];
    $state=array_values(array_filter($options['states'],static fn(array $s):bool=>$s['code']==='OPERATIVO'))[0];
    return array_replace(['type'=>$type,'code'=>null,'serial'=>null,'modelId'=>$model->id,'stateId'=>$state['id'],'hostname'=>null,'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'destination'=>null,'parentId'=>null,'version'=>null],$changes);
}
function destination(string $name):array{
    global $repo;$c=$repo->catalogs();return ['areaId'=>$c->areas[0]->id,'locationId'=>$c->locations[0]->id,'responsibleId'=>null,'responsibleName'=>$name];
}
function editEquipment(array $record,array $changes=[]):array{
    return array_replace(['type'=>$record['type'],'code'=>$record['code'],'serial'=>$record['serial'],'modelId'=>$record['modelId'],'stateId'=>$record['stateId'],'hostname'=>$record['hostname'],'description'=>$record['description'],'notes'=>$record['notes'],'imeis'=>$record['imeis'],'line'=>$record['line'],
        'destination'=>$record['areaId']===null?null:['areaId'=>$record['areaId'],'locationId'=>$record['locationId'],'responsibleId'=>$record['responsibleId'],'responsibleName'=>null],
        'parentId'=>$record['parentId'],'version'=>$record['version']],$changes);
}
$laptop=null;$phone=null;$phone2=null;$accessory=null;$article=null;
scenario('MariaDB módulos: lectura por roles y permisos de escritura',function(){
    foreach(['ADMIN','TECNICO','LECTOR'] as $role){foreach(['/dashboard','/equipment/options','/equipment','/history','/knowledge','/knowledge/categories'] as $path){moduleData(moduleApi('GET',$path,[],$role));}}
    foreach(['/equipment','/equipment/1/retire','/knowledge','/knowledge/categories','/catalogs/areas'] as $path){check(moduleApi('POST',$path,[],'LECTOR')['status']===403,'lector protegido');}
    check(moduleApi('POST','/history')['status']===405,'histórico inmutable');
});
scenario('MariaDB inventario: campos por sección y búsqueda acotada de responsables',function() use ($pdo) {
    $options=moduleData(moduleApi('GET','/equipment/options',[],'ADMIN',['type'=>'TELEFONO']));
    check(array_unique(array_column($options['catalogs']['models'],'type'))===['TELEFONO'],'Solo modelos de teléfonos.');
    check($options['responsibles']===[] && $options['parents']===[],'El formulario no descarga responsables ni equipos principales.');
    check(moduleApi('GET','/equipment/options',[],'ADMIN',['type'=>'INVALIDO'])['status']===400,'Valida el tipo de equipo.');
    $insert=$pdo->prepare("INSERT INTO responsables (codigo,tipo,nombre) VALUES (?,'PERSONA',?)");
    try {
        for ($index=1; $index<=40; $index++) {
            $insert->execute(['LOOKUP-QA-'.$index,sprintf('Búsqueda acotada %02d',$index)]);
        }
        $lastId=(string)$pdo->lastInsertId();
        $items=moduleData(moduleApi('GET','/equipment/responsibles',[],'ADMIN',['q'=>'busqueda acotada']));
        check(count($items)===30,'Cada consulta de opciones devuelve como máximo 30 personas.');
        $refined=moduleData(moduleApi('GET','/equipment/responsibles',[],'ADMIN',['q'=>'acotada 40']));
        check(array_column($refined,'id')===[$lastId],'Encuentra personas fuera de la primera lista.');
        $known=moduleData(moduleApi('GET','/equipment/responsibles',[],'ADMIN',['id'=>$lastId]));
        check(array_column($known,'name')===['Búsqueda acotada 40'],'Consulta la persona vinculada antes de editar.');
        check(moduleData(moduleApi('GET','/equipment/responsibles',[],'ADMIN',['q'=>'acotada %']))===[],'El comodín escrito se busca literalmente.');
    } finally {
        $pdo->exec("DELETE FROM responsables WHERE codigo LIKE 'LOOKUP-QA-%'");
    }
});
scenario('MariaDB equipos: alta y reasignación automática por serial, conservando datos opcionales',function()use(&$laptop,$pdo){
    $first=moduleData(moduleApi('POST','/equipment',equipmentBody('LAPTOP',['code'=>'LAP-PRUEBA','serial'=>'SERIAL-PRUEBA-01','hostname'=>'EQUIPO-ORIGINAL','destination'=>destination('Responsable de prueba A')])),201);
    check($first['created']&&$first['reassigned'],'alta asignada');$laptop=$first['item'];
    $again=moduleData(moduleApi('POST','/equipment',equipmentBody('LAPTOP',['code'=>'CODIGO-DIFERENTE','serial'=>'serial-prueba-01','destination'=>destination('Responsable de prueba B')])));
    check(!$again['created']&&$again['item']['id']===$laptop['id']&&$again['item']['code']==='LAP-PRUEBA','misma unidad');
    check($again['item']['hostname']==='EQUIPO-ORIGINAL'&&$again['item']['responsible']==='Responsable de prueba B','actualización y datos conservados');
    check((int)$pdo->query('SELECT COUNT(*) FROM asignaciones WHERE equipo_id='.(int)$laptop['id'].' AND finalizada_en IS NOT NULL')->fetchColumn()===1,'asignación anterior cerrada');$laptop=$again['item'];
});
scenario('MariaDB equipos: almacén conserva la última entrega sin asignar custodio', function () use ($pdo) {
    $states = array_column(moduleData(moduleApi('GET','/equipment/options'))['states'], 'id', 'code');
    $input = equipmentBody('LAPTOP', ['serial'=>'SERIAL-ESTATUS-01', 'destination'=>destination('Responsable estatus')]);
    $original = moduleData(moduleApi('POST','/equipment',$input), 201)['item'];
    $route = '/equipment/'.$original['id'];
    $maintenance = moduleData(moduleApi('PATCH',$route,editEquipment($original,['stateId'=>$states['MANTENIMIENTO']])));
    check($maintenance['item']['stateCode']==='MANTENIMIENTO' && !$maintenance['reassigned'], 'mantenimiento conserva la asignación');
    check($maintenance['item']['responsibleId']===$original['responsibleId'], 'mismo responsable');

    $stored = moduleData(moduleApi('POST','/equipment',array_replace($input,[
        'stateId'=>$states['ALMACEN'], 'destination'=>null,
    ])));
    $item = $stored['item'];
    check(!$stored['created'] && $stored['reassigned'] && $item['id']===$original['id'], 'mismo equipo por serial');
    check($item['stateCode']==='ALMACEN' && $item['responsibleId']===null, 'estatus y responsable guardados');
    check($item['areaId']===$original['areaId'] && $item['locationId']===$original['locationId'], 'destino conservado');
    $closed = $pdo->prepare('SELECT COUNT(*) FROM asignaciones WHERE equipo_id=? AND responsable_id=? AND finalizada_en IS NOT NULL');
    $closed->execute([$item['id'], $original['responsibleId']]);
    check((int)$closed->fetchColumn()===1, 'custodia anterior cerrada');

    $update = moduleData(moduleApi('PATCH',$route,editEquipment($item,[
        'destination'=>destination('Persona que entregó'),
    ])));
    check(!$update['reassigned'] && $update['item']['responsibleId']===null &&
        $update['item']['warehouseReturner']==='Persona que entregó' && $update['item']['stateCode']==='ALMACEN',
        'almacén conserva quién entregó sin crear una custodia vigente');
    $restored = moduleData(moduleApi('PATCH',$route,editEquipment($update['item'],[
        'stateId'=>$states['OPERATIVO'], 'destination'=>$input['destination'],
    ])));
    check($restored['reassigned'] && $restored['item']['responsibleId']===$original['responsibleId'], 'se puede volver a asignar');
});
scenario('MariaDB almacén: alta y actualización por serial conservan el nombre de la persona', function () use ($repo,$pdo) {
    $pdo->prepare('INSERT INTO usuarios (nombre_usuario,password_hash) VALUES (?,?)')->execute(['almacen-admin',NODE_HASH]);
    $actor = (string)$pdo->lastInsertId();
    $pdo->prepare("INSERT INTO usuario_roles SELECT ?,id FROM roles WHERE codigo='ADMIN'")->execute([$actor]);
    $session = callApi($repo,'/auth/login',['username'=>'almacen-admin','password'=>TEST_PASSWORD],null,['ip'=>'127.0.0.109']);
    check($session['status'] === 200, 'sesión de prueba aislada');
    $states = array_column($repo->equipmentOptions()['states'],'id','code');
    $input = equipmentBody('PC',['serial'=>'SERIAL-ALMACEN-PRUEBA','stateId'=>$states['ALMACEN'],
        'destination'=>destination('Persona de almacén')]);
    $create = moduleData(callApi($repo,'/equipment',$input,$session,['method'=>'POST','ip'=>'127.0.0.109']),201);
    check($create['item']['stateCode']==='ALMACEN' && $create['item']['responsibleId']===null &&
        $create['item']['warehouseReturner']==='Persona de almacén', 'el alta guarda a quien entregó sin asignarlo');
    $input['destination'] = destination('Otra persona de almacén');
    $diagnostic = null;
    $updateResponse = callApi($repo,'/equipment',$input,$session,['method'=>'POST','ip'=>'127.0.0.109'],null,
        static function (array $error) use (&$diagnostic): void {
            $diagnostic = ['type'=>$error['type'],'code'=>$error['code'],'status'=>$error['status'] ?? null];
        });
    if ($updateResponse['status'] !== 200 && $diagnostic !== null) {
        $updateResponse['body']['testDiagnostic'] = $diagnostic;
    }
    if ($updateResponse['status'] !== 200) {
        try {
            $repo->saveEquipment(new Inventory\UserId($actor), null, Inventory\EquipmentInput::parse($input, false), bin2hex(random_bytes(16)));
        } catch (Throwable $error) {
            throw new RuntimeException('Actualización directa: '.get_class($error).' código '.$error->getCode()
                .' en '.basename($error->getFile()).':'.$error->getLine());
        }
        throw new RuntimeException('La API falló, pero el guardado directo funcionó.');
    }
    $update = moduleData($updateResponse);
    check(!$update['created'] && $update['item']['id']===$create['item']['id'] &&
        $update['item']['stateCode']==='ALMACEN' && $update['item']['responsibleId']===null &&
        $update['item']['warehouseReturner']==='Otra persona de almacén',
        'el serial existente conserva la unidad y actualiza quién entregó');
    $searchDiagnostic = null;
    $searchResponse = callApi($repo,'/equipment',[],$session,['method'=>'GET','ip'=>'127.0.0.109',
        'query'=>['q'=>'Otra persona de almacén']],null,static function (array $error) use (&$searchDiagnostic): void {
            $searchDiagnostic = ['type'=>$error['type'],'code'=>$error['code']];
        });
    if ($searchResponse['status'] !== 200) {
        throw new RuntimeException('Búsqueda por persona de almacén: HTTP '.$searchResponse['status'].' '
            .json_encode($searchResponse['body'],JSON_UNESCAPED_UNICODE).' '
            .json_encode($searchDiagnostic,JSON_UNESCAPED_UNICODE));
    }
    $search = moduleData($searchResponse);
    check($search['total']===1 && $search['items'][0]['id']===$create['item']['id'], 'se puede buscar por quien entregó');
    $availabilityDiagnostic = null;
    $availabilityResponse = callApi($repo,'/assets',[],$session,['method'=>'GET','ip'=>'127.0.0.109',
        'query'=>['pending'=>'available','q'=>'SERIAL-ALMACEN-PRUEBA']],null,static function (array $error) use (&$availabilityDiagnostic): void {
            $availabilityDiagnostic = ['type'=>$error['type'],'code'=>$error['code']];
        });
    if ($availabilityResponse['status'] !== 200) {
        throw new RuntimeException('Consulta de disponibilidad en almacén: HTTP '.$availabilityResponse['status'].' '
            .json_encode($availabilityResponse['body'],JSON_UNESCAPED_UNICODE).' '
            .json_encode($availabilityDiagnostic,JSON_UNESCAPED_UNICODE));
    }
    $available = moduleData($availabilityResponse);
    check($available['total']===1, 'el equipo sigue disponible en almacén');
    $input['serial']='SERIAL-ALMACEN-SIN-UBICACION';
    $input['destination']=['areaId'=>null,'locationId'=>null,'responsibleId'=>null,'responsibleName'=>'Entrega sin ubicación'];
    $unlocated=moduleData(callApi($repo,'/equipment',$input,$session,['method'=>'POST','ip'=>'127.0.0.109']),201)['item'];
    check($unlocated['warehouseReturner']==='Entrega sin ubicación' && $unlocated['responsibleId']===null &&
        $unlocated['areaId']===null && $unlocated['locationId']===null, 'almacén admite la entrega sin área ni ubicación');
    $input['serial']='SERIAL-ASIGNACION-SIN-UBICACION';$input['stateId']=$states['OPERATIVO'];
    $invalid=callApi($repo,'/equipment',$input,$session,['method'=>'POST','ip'=>'127.0.0.109']);
    check($invalid['status']===400, 'una asignación personal sigue necesitando área y ubicación');
});
scenario('MariaDB equipos compartidos: responsables iguales sin duplicar la unidad', function () use ($repo,$pdo) {
    $pdo->prepare('INSERT INTO usuarios(nombre_usuario,password_hash) VALUES (?,?)')->execute(['compartidos-admin',NODE_HASH]);
    $actor=(string)$pdo->lastInsertId();
    $pdo->prepare("INSERT INTO usuario_roles SELECT ?,id FROM roles WHERE codigo='ADMIN'")->execute([$actor]);
    $session=callApi($repo,'/auth/login',['username'=>'compartidos-admin','password'=>TEST_PASSWORD],null,['ip'=>'127.0.0.115']);
    check($session['status']===200,'sesión aislada');
    $request=static fn(string $method,string $path,array $body=[],array $query=[]) =>
        callApi($repo,$path,$body,$session,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.115']);
    $people=[
        ['responsibleId'=>null,'responsibleName'=>'Persona compartida A'],
        ['responsibleId'=>null,'responsibleName'=>'Persona compartida B'],
    ];
    $destination=destination('Persona compartida A');
    $destination['responsibleName']=null;$destination['responsibles']=$people;
    $body=equipmentBody('PC',['serial'=>'SERIAL-COMPARTIDO-PRUEBA','code'=>'SHARED-FIXTURE','destination'=>$destination]);
    $before=$repo->dashboard()['types']['PC'];
    $item=moduleData($request('POST','/equipment',$body),201)['item'];
    check(count($item['responsibles'])===2 && $item['responsibles'][0]['name']==='Persona compartida A' &&
        $item['responsibles'][1]['name']==='Persona compartida B','dos asignaciones del mismo equipo');
    $after=$repo->dashboard()['types']['PC'];
    check($after['total']===$before['total']+1 && $after['assigned']===$before['assigned']+1,'el equipo se cuenta una vez');
    $pdo->prepare("UPDATE equipos SET estado_id=(SELECT id FROM estados_equipo WHERE codigo='MANTENIMIENTO') WHERE id=?")->execute([$item['id']]);
    $maintained=$repo->dashboard()['types']['PC'];
    check($maintained['assigned']===$after['assigned'] && $maintained['review']===$after['review']+1
        && $maintained['assignedReview']===$after['assignedReview']+1,'un equipo en mantenimiento con responsables cuenta una vez en el traslape');
    $pdo->prepare("UPDATE equipos SET estado_id=(SELECT id FROM estados_equipo WHERE codigo='OPERATIVO') WHERE id=?")->execute([$item['id']]);
    $available=moduleData($request('GET','/equipment',[],['available'=>'1','q'=>$body['serial']]));
    check($available['total']===0,'Un equipo compartido con custodios vigentes no aparece como disponible.');
    check(moduleData($request('GET','/equipment',[],['q'=>'Persona compartida B']))['total']===1,
        'la búsqueda encuentra a cualquiera de las personas');
    $again=moduleData($request('POST','/equipment',$body));
    check(!$again['created'] && $again['item']['id']===$item['id'] &&
        $again['item']['responsibles']===$item['responsibles'], 'el serial no duplica el equipo ni las asignaciones');
    $lower=$body;$lower['serial']=strtolower($body['serial']);
    $caseInsensitive=moduleData($request('POST','/equipment',$lower));
    check(!$caseInsensitive['created'] && $caseInsensitive['item']['id']===$item['id'],
        'el serial no se duplica por diferencias entre mayúsculas y minúsculas');
    $oldClient=$body;$oldClient['destination']=destination('Persona compartida A');
    $preserved=moduleData($request('POST','/equipment',$oldClient))['item'];
    check(count($preserved['responsibles'])===2,'un cliente anterior no elimina al segundo responsable al guardar');
    $invalid=$body;$invalid['destination']['responsibles']=[$people[0],$people[0]];
    check($request('POST','/equipment',$invalid)['status']===400,'no se repite una persona');
    $remove=$body;$remove['destination']['responsibles']=[$people[1]];
    $onlyB=moduleData($request('POST','/equipment',$remove))['item'];
    check(count($onlyB['responsibles'])===1 && $onlyB['responsibles'][0]['id']===$item['responsibles'][1]['id'] &&
        $onlyB['responsibles'][0]['assignmentId']===$item['responsibles'][1]['assignmentId'],
        'al quitar una persona la asignación de la otra se conserva');
    $restored=moduleData($request('POST','/equipment',$body))['item'];
    check(count($restored['responsibles'])===2 && $restored['id']===$item['id'],'se puede volver a compartir la unidad');
});
scenario('MariaDB Dashboard: las consultas de almacén y mantenimiento coinciden con sus contadores',function()use($pdo,$actors) {
    $models=moduleData(moduleApi('GET','/equipment/options',[],'LECTOR',['type'=>'PC']))['catalogs']['models'];
    $pdo->exec("INSERT INTO estados_equipo (codigo,nombre) VALUES ('LEGADO_1','Operativo anterior'),('LEGADO_2','Mantenimiento anterior')
        ON DUPLICATE KEY UPDATE codigo=codigo");
    $codes=['ALMACEN','LEGADO_1','MANTENIMIENTO','LEGADO_2','BAJA'];
    $insert=$pdo->prepare("INSERT INTO equipos (codigo_inventario,numero_serie,modelo_id,estado_id,creado_por)
        SELECT ?,?,?,id,? FROM estados_equipo WHERE codigo=?");
    try {
        foreach ($codes as $code) {
            $insert->execute(['DISP-QA-'.$code,'DISP-QA-'.$code,$models[0]['id'],$actors['ADMIN'],$code]);
        }
        $query=['available'=>'1','type'=>'PC'];
        $full=moduleData(moduleApi('GET','/equipment',[],'LECTOR',$query));
        $counts=moduleData(moduleApi('GET','/dashboard',[],'LECTOR'))['types'];
        check($full['total']===$counts['PC']['available'],'El contador usa el mismo criterio que la consulta.');
        $found=moduleData(moduleApi('GET','/equipment',[],'LECTOR',$query+['q'=>'DISP-QA-']));
        check($found['total']===2 && array_column($found['items'],'stateCode')===['LEGADO_1','ALMACEN'],
            'Consulta equipos operativos y en almacén, y excluye mantenimiento y bajas.');
        $review=['review'=>'1','type'=>'PC'];
        $maintenance=moduleData(moduleApi('GET','/equipment',[],'LECTOR',$review));
        check($maintenance['total']===$counts['PC']['review'],'El contador de mantenimiento coincide con la consulta.');
        $found=moduleData(moduleApi('GET','/equipment',[],'LECTOR',$review+['q'=>'DISP-QA-']));
        check($found['total']===2 && array_column($found['items'],'stateCode')===['LEGADO_2','MANTENIMIENTO'],
            'La búsqueda de mantenimiento reconoce los estados vigente y heredado.');
    } finally {
        $pdo->exec("DELETE FROM equipos WHERE codigo_inventario LIKE 'DISP-QA-%'");
    }
});
scenario('MariaDB teléfonos: IMEI con ceros iniciales, dual SIM y upsert',function()use(&$phone){
    $body=equipmentBody('TELEFONO',['code'=>'TEL-PRUEBA-01','imeis'=>[['value'=>'000000000000001','slot'=>1],['value'=>'000000000000002','slot'=>2]],'line'=>'+524421111111','destination'=>destination('Responsable teléfono A')]);
    $created=moduleData(moduleApi('POST','/equipment',$body),201);$phone=$created['item'];check($phone['imeis'][0]['value']==='000000000000001','IMEI como texto');
    $again=moduleData(moduleApi('POST','/equipment',equipmentBody('TELEFONO',['imeis'=>[['value'=>'000000000000001','slot'=>1]],'destination'=>destination('Responsable teléfono B')])));
    check($again['item']['id']===$phone['id']&&!$again['created']&&count($again['item']['imeis'])===2,'upsert y segunda ranura conservada');$phone=$again['item'];
    $swap=moduleData(moduleApi('PATCH','/equipment/'.$phone['id'],editEquipment($phone,['imeis'=>[['value'=>'000000000000002','slot'=>1],['value'=>'000000000000001','slot'=>2]]])));$phone=$swap['item'];check($phone['imeis'][0]['value']==='000000000000002','intercambio de ranuras');
});
scenario('MariaDB equipos: identidades contradictorias y versiones obsoletas no cambian datos',function()use(&$laptop,$phone,$pdo){
    $before=(int)$pdo->query('SELECT COUNT(*) FROM equipos')->fetchColumn();
    $conflict=moduleApi('POST','/equipment',equipmentBody('TELEFONO',['serial'=>$laptop['serial'],'imeis'=>$phone['imeis']]));
    check($conflict['status']===409&&str_contains(json_encode($conflict['body'],JSON_UNESCAPED_UNICODE),'El serial y el IMEI'),'dos identidades');
    if($laptop['code']!==null){$codeTaken=moduleApi('PATCH','/equipment/'.$phone['id'],editEquipment($phone,['code'=>$laptop['code']]));
    check($codeTaken['status']===409&&str_contains(json_encode($codeTaken['body'],JSON_UNESCAPED_UNICODE),'El código de inventario ya está registrado en otro equipo'),'el aviso nombra el código duplicado');}else{echo "AVISO: el equipo de prueba no tiene código\n";}
    $stale=editEquipment($laptop,['notes'=>'Primera edición']);$saved=moduleData(moduleApi('PATCH','/equipment/'.$laptop['id'],$stale));
    check(moduleApi('PATCH','/equipment/'.$laptop['id'],$stale)['status']===409,'versión obsoleta');$laptop=$saved['item'];
    check((int)$pdo->query('SELECT COUNT(*) FROM equipos')->fetchColumn()===$before,'sin duplicados');
    foreach([['modelId'=>1],['stateId'=>'999999999'],['imeis'=>[['value'=>'1234','slot'=>1]]],['imeis'=>[['value'=>'000000000000003','slot'=>1],['value'=>'000000000000004','slot'=>1]]],['line'=>'442111111']]as$change){check(moduleApi('POST','/equipment',equipmentBody('TELEFONO',$change))['status']===400,'validación de entradas');}
});
scenario('MariaDB líneas: el número nacional transfiere la línea existente y conserva su historia',function()use(&$phone,&$phone2,$pdo,$repo){
    $before=$phone['version'];$body=equipmentBody('TELEFONO',['code'=>'TEL-PRUEBA-02','imeis'=>[['value'=>'000000000000003','slot'=>1]],'line'=>'4421111111']);
    $phone2=moduleData(moduleApi('POST','/equipment',$body),201)['item'];$phone=moduleData(moduleApi('GET','/equipment/'.$phone['id']));
    check($phone['line']===null&&$phone2['line']==='+524421111111'&&$phone['version']!==$before,'transferencia consistente');
    check((int)$pdo->query("SELECT COUNT(*) FROM lineas_telefonicas WHERE numero_e164='+524421111111'")->fetchColumn()===1,'Ambas capturas representan una sola línea.');
    $search=moduleData(moduleApi('GET','/equipment',[],'ADMIN',['type'=>'TELEFONO','q'=>'4421111111']));
    check($search['total']===1 && $search['items'][0]['id']===$phone2['id'],'La búsqueda acepta los 10 dígitos.');
    $record=$repo->equipment(new Inventory\EntityId($phone2['id']));
    $custody=Inventory\CustodyEquipment::fromRecord($record,[['name'=>'Firmante de prueba']]);
    check($custody->line==='4421111111','El resguardo compartido muestra el número nacional.');
});
scenario('MariaDB responsables: depura nombres con respaldo de origen y conserva las identidades',function()use($pdo){
    $create=$pdo->prepare('INSERT INTO responsables(codigo,nombre,tipo) VALUES (?,?,?)');
    $create->execute(['QA-RESP-LEGADO','5 Ángela Pérez','PERSONA']);
    $person=$pdo->lastInsertId();
    $create->execute(['QA-RESP-ESPACIO',"  Elena\u{00A0}   Salas ",'PERSONA']);
    $spacing=$pdo->lastInsertId();
    $create->execute(['QA-RESP-PUESTO','7 Estación Ensamble','PUESTO']);
    $station=$pdo->lastInsertId();
    $create->execute(['QA-RESP-SIN-ORIGEN','2 Luis Pérez','PERSONA']);
    $withoutEvidence=$pdo->lastInsertId();
    $source = ['assignment'=>['responsible'=>['code'=>'QA-RESP-LEGADO','name'=>'5 Ángela Pérez']]];
    $pdo->prepare("INSERT INTO auditoria_eventos(accion,entidad,despues) VALUES('EQUIPO_IMPORTADO','equipos',?)")
        ->execute([json_encode($source,JSON_THROW_ON_ERROR)]);
    $sql=file_get_contents(dirname(__DIR__).'/database/migrations/015_limpieza_nombres_responsables.sql');
    for ($attempt=0;$attempt<2;$attempt++) {
        $batch=$pdo->query($sql);
        while ($batch->nextRowset()) { $batch->fetchAll(); }
        $batch->closeCursor();
    }
    $names=$pdo->query("SELECT id,nombre FROM responsables WHERE codigo LIKE 'QA-RESP-%'")->fetchAll(PDO::FETCH_KEY_PAIR);
    check($names[$person]==='Ángela Pérez' && $names[$spacing]==='Elena Salas','Limpia prefijo confirmado y espacio Unicode.');
    check($names[$station]==='7 Estación Ensamble' && $names[$withoutEvidence]==='2 Luis Pérez','Conserva números fuera del alcance confirmado.');
    $events=$pdo->query("SELECT entidad_id,antes,despues FROM auditoria_eventos WHERE accion='RESPONSABLE_NOMBRE_DEPURADO' ORDER BY id")->fetchAll();
    check(count($events)===2,'Audita una vez por persona aunque se reimporte.');
    $audit=array_column($events,null,'entidad_id')[$person];
    check(json_decode($audit['antes'],true)['name']==='5 Ángela Pérez' && json_decode($audit['despues'],true)['name']==='Ángela Pérez','Preserva el nombre original.');
});
scenario('MariaDB responsables: reutiliza nombres por área y conserva el IMEI primario al actualizar por el secundario',function()use($pdo,$repo){
    $name='Responsable homónimo de prueba';
    $first=destination($name);
    $phoneBody=equipmentBody('TELEFONO',[
        'imeis'=>[['value'=>'000000000000081','slot'=>1],['value'=>'000000000000082','slot'=>2]],
        'destination'=>$first,
    ]);
    $original=moduleData(moduleApi('POST','/equipment',$phoneBody),201)['item'];
    $samePerson=moduleData(moduleApi('POST','/equipment',equipmentBody('PC',['destination'=>$first])),201)['item'];
    check($samePerson['responsibleId']===$original['responsibleId'],'reutiliza persona por nombre');

    $pdo->prepare("INSERT INTO responsables(codigo,nombre) VALUES ('HOMONIMO-PRUEBA',?)")->execute([$name]);
    $other=(string)$pdo->lastInsertId();
    $second=array_replace($first,['areaId'=>$repo->catalogs()->areas[1]->id,'responsibleName'=>null,'responsibleId'=>$other]);
    moduleData(moduleApi('POST','/equipment',equipmentBody('PC',['destination'=>$second])),201);
    $change=array_replace($second,['responsibleName'=>$name,'responsibleId'=>null]);
    $updated=moduleData(moduleApi('POST','/equipment',array_replace($phoneBody,[
        'imeis'=>[['value'=>'000000000000082','slot'=>1]],'destination'=>$change,
    ])));
    check(!$updated['created']&&$updated['item']['id']===$original['id'],'identidad física estable');
    check($updated['item']['responsibleId']===$other&&$updated['reassigned'],'homónimo resuelto por área');
    check($updated['item']['imeis']===$original['imeis'],'se conservan ambos IMEI y sus ranuras');
    $groups=moduleData(moduleApi('GET','/tracking',[],'ADMIN',['mode'=>'names','q'=>$name]));
    check($groups['total']===1&&$groups['items'][0]['count']===2,'dos identidades para revisar');
    $review=moduleData(moduleApi('GET','/tracking/detail',[],'ADMIN',['mode'=>'names','key'=>$groups['items'][0]['key']]));
    check(count(array_unique(array_column($review['items'],'responsibleId')))===2,'muestra los Id reales y sus asignaciones');
});
scenario('MariaDB accesorios: vínculo con equipo principal y rechazo de padre inválido',function()use(&$accessory,$laptop,$phone){
    $accessory=moduleData(moduleApi('POST','/equipment',equipmentBody('OTRO',['code'=>'DOCK-PRUEBA','serial'=>'DOCK-SERIAL-01','parentId'=>$laptop['id']])),201)['item'];
    check($accessory['parentId']===$laptop['id'],'padre correcto');$parent=moduleData(moduleApi('GET','/equipment/'.$laptop['id']));check(count($parent['components'])===1,'accesorio visible');
    check(moduleApi('POST','/equipment',equipmentBody('OTRO',['parentId'=>$phone['id']]))['status']===400,'teléfono no es padre de estación');
});
scenario('MariaDB bajas: conserva identidad, cierra asignaciones y no da de baja accesorios',function()use(&$laptop,&$accessory){
    $path='/equipment/'.$laptop['id'].'/retire';
    check(moduleApi('POST',$path,['version'=>$laptop['version'],'reason'=>'Baja incompleta'])['status']===400,'Requiere checklist de baja.');
    $body=['version'=>$laptop['version'],'reason'=>'Baja de prueba','date'=>(new DateTimeImmutable('now',new DateTimeZone('America/Mexico_City')))->format('Y-m-d'),
        'authorizedBy'=>'Autorizador de prueba','authorization'=>'AUT-001','wipeMethod'=>'SOBRESCRITURA','wipeEvidence'=>'BOR-001',
        'outcome'=>'BORRADO_RECICLAJE','evidence'=>'DIS-001','disposedBy'=>'Responsable de prueba'];
    $retired=moduleData(moduleApi('POST',$path,$body));
    check(moduleApi('POST',$path,$body)['status']===200,'Permite repetir la misma solicitud de baja segura.');
    $movements=moduleData(moduleApi('GET','/assets/equipo/'.$laptop['id'].'/movements'));
    check($movements['total']===1 && $movements['items'][0]['disposal']['wipeEvidence']==='BOR-001','Método y evidencia auditables.');
    check($retired['stateCode']==='BAJA'&&$retired['serial']===$laptop['serial']&&$retired['areaId']===null,'baja trazable');
    $accessory=moduleData(moduleApi('GET','/equipment/'.$accessory['id']));check($accessory['parentId']===null&&$accessory['stateCode']==='OPERATIVO','accesorio vigente sin vínculo');
    $reactivated=moduleData(moduleApi('POST','/equipment',equipmentBody('LAPTOP',['serial'=>$laptop['serial'],'destination'=>destination('Responsable reactivado')])));
    check($reactivated['item']['id']===$laptop['id']&&$reactivated['item']['stateCode']==='OPERATIVO','reactiva misma unidad');$laptop=$reactivated['item'];
});
scenario('MariaDB equipos: fallo de auditoría revierte equipo, responsable y asignación',function()use($pdo){
    $counts=[];foreach(['equipos','responsables','asignaciones']as$t)$counts[$t]=(int)$pdo->query('SELECT COUNT(*) FROM '.$t)->fetchColumn();
    $pdo->exec("CREATE TRIGGER test_module_audit BEFORE INSERT ON auditoria_eventos FOR EACH ROW BEGIN IF NEW.accion='EQUIPO_CREADO' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fixture rollback'; END IF; END");
    try{check(moduleApi('POST','/equipment',equipmentBody('PC',['serial'=>'ROLLBACK-SERIAL','destination'=>destination('Responsable rollback')]))['status']===503,'error controlado');foreach($counts as$t=>$n)check((int)$pdo->query('SELECT COUNT(*) FROM '.$t)->fetchColumn()===$n,'rollback '.$t);}finally{$pdo->exec('DROP TRIGGER test_module_audit');}
});
scenario('MariaDB listados: filtros por tipo, serial, IMEI, literal de búsqueda y estados anteriores',function()use($pdo){
    $result=moduleData(moduleApi('GET','/equipment',[],'LECTOR',['type'=>'TELEFONO','q'=>'000000000000001','page'=>'1']));check($result['total']===1,'IMEI exacto');
    check(moduleData(moduleApi('GET','/equipment',[], 'ADMIN',['q'=>"%' OR 1=1 --"]))['total']===0,'búsqueda parametrizada');
    $pdo->exec("INSERT INTO estados_equipo(codigo,nombre) VALUES('LEGADO_0','Estado anterior 0')");$state=(string)$pdo->lastInsertId();
    $record = moduleData(moduleApi('POST','/equipment',equipmentBody('PC',['code'=>'PC-ESTADO-ANTERIOR','stateId'=>$state])),201)['item'];
    check($record['stateCode']==='LEGADO_0','estado original conservado en el registro');
    check(moduleApi('GET','/equipment',[], 'ADMIN',['page'=>'1.5'])['status']===400,'página entera');
});
scenario('MariaDB observaciones: elimina referencias CSV y conserva comentarios, accesorios e identidad', function () use ($pdo, $repo) {
    $mixed = "Nota capturada.\n\nEstado anterior: 1 (sin reinterpretar).\nObservaciones de origen: Revisión pendiente.\n"
        . "Equipo adicional informado: Monitor y teclado\nIMEI de origen pendiente de verificar: 123\n"
        . "Nombres de red de origen: EQUIPO-01 / EQUIPO-02\nAsignación pendiente de conciliar: Pendiente\n"
        . "Origen: PC.csv fila 1 (id PC1); PC.csv fila 2 (id PC2)\nOtra nota real.";
    $synthetic = "Estado anterior: 0 (sin reinterpretar).\nOrigen: Otros.CSV fila 1 (id 1)";
    $original = moduleData(moduleApi('POST','/equipment',equipmentBody('PC',[
        'code'=>'CODIGO-INTERNO-PRUEBA','notes'=>$mixed,
    ])),201)['item'];
    $onlyImport = moduleData(moduleApi('POST','/equipment',equipmentBody('OTRO',['notes'=>$synthetic])),201)['item'];

    $migration = file_get_contents(dirname(__DIR__).'/database/migrations/007_observaciones_equipos.sql');
    for ($attempt=0; $attempt<2; $attempt++) {
        $statement = $pdo->query($migration);
        while ($statement->nextRowset()) {}
        $statement->closeCursor();
    }
    $clean = moduleData(moduleApi('GET','/equipment/'.$original['id']));
    check($clean['notes']==="Nota capturada.\n\nRevisión pendiente.\nOtra nota real.", 'conserva solo las observaciones reales');
    check($clean['reportedAccessories']==='Monitor y teclado', 'conserva los accesorios fuera de las observaciones');
    check(moduleData(moduleApi('GET','/equipment/'.$onlyImport['id']))['notes']===null, 'sin observaciones si solo había referencias');
    $auditCount = $pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion='OBSERVACIONES_DEPURADAS'");
    check((int)$auditCount->fetchColumn()===1, 'la depuración es idempotente');

    $changed = moduleData(moduleApi('PATCH','/equipment/'.$clean['id'],editEquipment($clean,[
        'code'=>null, 'notes'=>'Revisión concluida.',
    ])))['item'];
    check($changed['code']===$original['code'] && $changed['notes']==='Revisión concluida.', 'editar sin exponer el código conserva la identidad');
    $custody = Inventory\CustodyEquipment::fromRecord($repo->equipment(new Inventory\EntityId($clean['id'])));
    check($custody->accessories==='Monitor y teclado', 'los accesorios siguen disponibles para el resguardo');
});
scenario('MariaDB estatus heredado: depura notas del histórico sin modificar estados ni comentarios reales',function()use($pdo){
    $marker = "Estado\nanterior1\n(sin\nreinterpre\ntar).";
    $pdo->exec("UPDATE estados_equipo SET nombre='Estado anterior: 0 (sin reinterpretar).' WHERE codigo='LEGADO_0'");
    $save = $pdo->prepare("INSERT INTO auditoria_eventos(accion,entidad,antes,despues) VALUES ('PRUEBA_NOTA_LEGADA','equipos',?,?)");
    $snapshot = ['stateCode'=>'LEGADO_1','stateName'=>$marker,'type'=>'PC','notes'=>"Observación real.\r\n".$marker."\r\nRevisión pendiente."];
    $save->execute([json_encode($snapshot,JSON_THROW_ON_ERROR),json_encode(array_replace($snapshot,['notes'=>$marker]),JSON_THROW_ON_ERROR)]);
    $log = (string)$pdo->lastInsertId();
    $migration = file_get_contents(dirname(__DIR__).'/database/migrations/010_texto_estatus_legado.sql');
    for ($attempt=0; $attempt<2; $attempt++) {
        $statement = $pdo->query($migration);
        while ($statement->nextRowset()) {}
        $statement->closeCursor();
    }
    $row = $pdo->query('SELECT antes,despues FROM auditoria_eventos WHERE id='.(int)$log)->fetch();
    $before = json_decode($row['antes'],true,8,JSON_THROW_ON_ERROR);
    $after = json_decode($row['despues'],true,8,JSON_THROW_ON_ERROR);
    check($before===array_replace($snapshot,['stateName'=>'Operativo','notes'=>"Observación real.\r\nRevisión pendiente."]), 'Preserva las dos notas reales.');
    check($after===array_replace($snapshot,['stateName'=>'Operativo','notes'=>null]), 'Conserva el evento cuando la nota queda vacía.');
    check($pdo->query("SELECT nombre FROM estados_equipo WHERE codigo='LEGADO_0'")->fetchColumn()==='Por confirmar','Etiqueta del catálogo sin cambiar el código.');
    check((int)$pdo->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion='TEXTO_ESTATUS_DEPURADO'")->fetchColumn()===1,'La migración se puede repetir.');
});
scenario('MariaDB catálogos: edición y desactivación preservan referencias y detectan conflictos',function()use($laptop){
    $c=moduleData(moduleApi('GET','/catalogs'));$model=array_values(array_filter($c['models'],static fn(array$m):bool=>$m['id']===$laptop['modelId']))[0];
    $body=['name'=>$model['name'].' PRUEBA','brand'=>$model['brand'],'type'=>$model['type'],'active'=>true,'version'=>$model['version']];
    $updated=moduleData(moduleApi('PATCH','/catalogs/models/'.$model['id'],$body));
    check(moduleApi('PATCH','/catalogs/models/'.$model['id'],$body)['status']===409,'versión de catálogo');
    check(moduleApi('PATCH','/catalogs/models/'.$model['id'],array_replace($body,['type'=>'TELEFONO','version'=>$updated['version']]))['status']===409,'tipo en uso protegido');
    $area=moduleData(moduleApi('POST','/catalogs/areas',['name'=>'Área temporal de prueba']),201)['option'];
    $area=moduleData(moduleApi('PATCH','/catalogs/areas/'.$area['id'],['name'=>'Área temporal editada','active'=>false,'version'=>$area['version']]));check(!$area['active'],'desactivación');
    $d=destination('Destino inválido');$d['areaId']=$area['id'];check(moduleApi('POST','/equipment',equipmentBody('PC',['destination'=>$d]))['status']===400,'destino inactivo no asignable');
    $brand=moduleData(moduleApi('POST','/catalogs/brands',['name'=>'Marca temporal sin modelos']),201)['option'];
    check(moduleApi('POST','/catalogs/brands/'.$brand['id'].'/remove',['version'=>$brand['version']],'TECNICO')['status']===403,'solo admin elimina marca');
    check(moduleApi('POST','/catalogs/brands/'.$brand['id'].'/remove',['version'=>$brand['version']])['status']===204,'marca sin referencias eliminada');
});
scenario('MariaDB histórico: filtros, antes/después, roles y campos protegidos',function()use($laptop,$pdo){
    $events=moduleData(moduleApi('GET','/history',[],'LECTOR',['equipmentId'=>$laptop['id'],'entity'=>'equipos']));check($events['total']>=4,'historia del equipo');
    $detail=moduleData(moduleApi('GET','/history/'.$events['items'][0]['id'],[],'LECTOR'));check(array_key_exists('before',$detail)&&array_key_exists('after',$detail),'comparación');
    $pdo->exec("INSERT INTO auditoria_eventos(accion,entidad,despues) VALUES('TEST_PROTECCION','usuarios','{\"password\":\"no-publicar\",\"id\":9007199254740993}')");$id=(string)$pdo->lastInsertId();
    check(moduleApi('GET','/history/'.$id,[],'LECTOR')['status']===404,'lector no ve acceso');$safe=moduleData(moduleApi('GET','/history/'.$id));check($safe['after']['password']==='[Protegido]'&&$safe['after']['id']==='9007199254740993','redacción y precisión');
    check(moduleApi('GET','/history',[], 'ADMIN',['from'=>'2026-11-31'])['status']===400,'fecha inválida');
});
scenario('MariaDB conocimiento: borradores privados, publicación, edición concurrente y categorías',function()use(&$article){
    $category=moduleData(moduleApi('POST','/knowledge/categories',['name'=>'Procedimientos de prueba']),201);
    $body=['title'=>'Procedimiento de prueba','content'=>"## Solución\n\n1. Revisar conexión\n2. Reiniciar\n\n<script>alert('no ejecutar')</script>",'categoryId'=>$category['id'],'state'=>'BORRADOR','version'=>null];
    $article=moduleData(moduleApi('POST','/knowledge',$body),201);check(moduleApi('GET','/knowledge/'.$article['id'],[],'LECTOR')['status']===404,'borrador privado');
    $body['version']=$article['version'];$body['state']='PUBLICADO';$published=moduleData(moduleApi('PATCH','/knowledge/'.$article['id'],$body));
    check(moduleApi('PATCH','/knowledge/'.$article['id'],$body)['status']===409,'conflicto de artículo');$article=$published;
    $read=moduleData(moduleApi('GET','/knowledge/'.$article['id'],[],'LECTOR'));check($read['content']===$body['content'],'lectura publicada');
    check(moduleData(moduleApi('GET','/knowledge',[],'LECTOR',['q'=>'Procedimiento de prueba']))['total']===1,'búsqueda');
});
scenario('MariaDB conocimiento: contenido largo, archivo lógico y recuperación por editor',function()use(&$article){
    $body=['title'=>$article['title'],'content'=>str_repeat('a',18000),'categoryId'=>$article['categoryId'],'state'=>'PUBLICADO','version'=>$article['version']];
    $article=moduleData(moduleApi('PATCH','/knowledge/'.$article['id'],$body));check(strlen($article['content'])===18000,'contenido mayor de 16 KB');
    $article=moduleData(moduleApi('POST','/knowledge/'.$article['id'].'/archive',['version'=>$article['version']]));check($article['state']==='ARCHIVADO','archivado');
    check(moduleApi('GET','/knowledge/'.$article['id'],[],'LECTOR')['status']===404,'oculto al lector');
    $body['version']=$article['version'];$article=moduleData(moduleApi('PATCH','/knowledge/'.$article['id'],$body));check($article['state']==='PUBLICADO','recuperación');
});
scenario('MariaDB conocimiento: auditoría fallida revierte el artículo y su categoría General',function()use($pdo){
    $general=$pdo->query("SELECT id FROM categorias_conocimiento WHERE nombre='General'")->fetchColumn();
    if($general!==false)$pdo->exec("UPDATE categorias_conocimiento SET nombre='General anterior' WHERE id=".(int)$general);
    $count=(int)$pdo->query('SELECT COUNT(*) FROM articulos_conocimiento')->fetchColumn();
    $pdo->exec("CREATE TRIGGER test_article_audit BEFORE INSERT ON auditoria_eventos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='fixture rollback'");
    try{check(moduleApi('POST','/knowledge',['title'=>'Artículo rollback','content'=>'Contenido','categoryId'=>null,'state'=>'BORRADOR','version'=>null])['status']===503,'fallo controlado');check((int)$pdo->query('SELECT COUNT(*) FROM articulos_conocimiento')->fetchColumn()===$count,'artículo revertido');check((int)$pdo->query("SELECT COUNT(*) FROM categorias_conocimiento WHERE nombre='General'")->fetchColumn()===0,'categoría revertida');}
    finally{$pdo->exec('DROP TRIGGER test_article_audit');if($general!==false)$pdo->exec("UPDATE categorias_conocimiento SET nombre='General' WHERE id=".(int)$general);}
});
scenario('MariaDB módulos: IDs de equipos superiores a JavaScript se conservan como cadenas',function()use($pdo,$repo,$actors){
    $input=equipmentBody('PC');$large='9007199254740993';$pdo->prepare('INSERT INTO equipos(id,codigo_inventario,modelo_id,estado_id,creado_por)VALUES(?,?,?,?,?)')->execute([$large,'EQUIPO-ID-GRANDE',$input['modelId'],$input['stateId'],$actors['ADMIN']]);
    $record=moduleData(moduleApi('GET','/equipment/'.$large));check($record['id']===$large,'ID exacto');
    $search=moduleData(moduleApi('GET','/equipment',[],'ADMIN',['q'=>$large]));check($search['total']===1&&$search['items'][0]['id']===$large,'búsqueda por Id sin redondeo');
    check(moduleData(moduleApi('GET','/equipment',[],'ADMIN',['q'=>'9007199254740992']))['total']===0,'no confunde IDs consecutivos grandes');
    $oldest=moduleData(moduleApi('GET','/equipment',[],'ADMIN',['q'=>'1']));check($oldest['items'][0]['id']==='1','coincidencia exacta del Id primero');
    $summary=$repo->dashboard();
    check($summary['types']['LAPTOP']['total']>=1&&$summary['types']['TELEFONO']['total']>=2,'resumen real');
    foreach($summary['types'] as $name=>$t){
        check($t['assignedReview']>=0&&$t['assignedReview']<=min($t['assigned'],$t['review']),'el traslape de '.$name.' cabe en asignados y en mantenimiento');
        check($t['available']+($t['assigned']-$t['assignedReview'])+$t['review']<=$t['total'],'las etapas de '.$name.' no se cuentan dos veces');
    }
    check(isset($summary['types']['TELEFONO']['available'],$summary['types']['TELEFONO']['review'])
        && $summary['types']['TELEFONO']['available']>=0&&$summary['types']['TELEFONO']['review']>=0,
        'resumen de dispositivos incluye disponibilidad y revisión');
});
scenario('MariaDB upsert simultáneo: dos procesos crean una sola unidad',function()use($pdo){
    $serial='RACE-'.strtoupper(bin2hex(random_bytes(6)));$processes=[];
    foreach(['Proceso A','Proceso B']as$name){
        $body=equipmentBody('PC',['serial'=>$serial,'hostname'=>$name]);
        $pipes=[];$process=proc_open([PHP_BINARY,__DIR__.'/equipment-upsert-worker.php',base64_encode(json_encode($body,JSON_THROW_ON_ERROR))],[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
        check(is_resource($process),'proceso creado');fclose($pipes[0]);$processes[]=[$process,$pipes];
    }
    $results=[];
    foreach($processes as[$process,$pipes]){$output=stream_get_contents($pipes[1]);$error=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);check(proc_close($process)===0,'proceso finaliza: '.$error);$results[]=json_decode($output,true,32,JSON_THROW_ON_ERROR);}
    check($results[0]['id']===$results[1]['id']&&$results[0]['created']!==$results[1]['created'],'mismo equipo y una sola alta');
    $q=$pdo->prepare('SELECT COUNT(*) FROM equipos WHERE numero_serie=?');$q->execute([$serial]);check((int)$q->fetchColumn()===1,'unicidad bajo concurrencia');
});
echo "16 escenarios de módulos con MariaDB real aprobados.\n";
