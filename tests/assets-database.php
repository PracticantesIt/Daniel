<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
require_once __DIR__ . '/custody-fixture.php';
if (!getenv('TEST_DB_HOST')) { echo "Integración de activos pendiente de MariaDB de pruebas.\n"; exit; }
if (getenv('TEST_DB_NAME') !== 'inventario_test') { throw new RuntimeException('Solo se permite inventario_test.'); }

$config = [
    'host'=>getenv('TEST_DB_HOST'), 'port'=>(int)(getenv('TEST_DB_PORT') ?: 3306),
    'user'=>getenv('TEST_DB_USER'), 'password'=>getenv('TEST_DB_PASS'), 'database'=>'inventario_test',
];
$repo = new Inventory\DatabaseRepository($config);
$migration = new PDO('mysql:host='.$config['host'].';port='.$config['port'].';dbname=inventario_test', $config['user'],$config['password'], [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$migration->exec(file_get_contents(dirname(__DIR__).'/database/migrations/014_evidencias_movimientos.sql'));
// Las pruebas de activos tienen su propia ventana de solicitudes con datos ficticios.
$migration->exec('DELETE FROM auth_limites');
$login = static fn(string $user): array => callApi(
    $repo, '/auth/login', ['username'=>$user,'password'=>TEST_PASSWORD], null, ['ip'=>'127.0.0.106']
);
$admin = $login('modules-admin');
$reader = $login('modules-reader');
check($admin['status'] === 200 && $reader['status'] === 200, 'Sesiones de prueba.');
$api = static fn(string $method, string $path, array $body = [], array $query = [], bool $readOnly = false): array =>
    callApi($repo, $path, $body, $readOnly ? $reader : $admin, ['method'=>$method,'query'=>$query,'ip'=>'127.0.0.106']);
$data = static function (array $response, int $status = 200): array {
    check($response['status'] === $status, 'HTTP ' . $status . ' esperado; llegó ' . $response['status'] . ' ' . json_encode($response['body'], JSON_UNESCAPED_UNICODE));
    return $response['body'];
};
$profile = [
    'code'=>'IA-PRUEBA-01','name'=>'=Prueba de texto','category'=>'INFORMACION','owner'=>'Ingeniería',
    'custodian'=>'Custodio de prueba','department'=>'Área de prueba','location'=>null,'purchaseDate'=>null,
    'arrivalDate'=>null,'provider'=>null,'licenseStart'=>null,'licenseEnd'=>null,'contractReference'=>null,
    'classification'=>'CONFIDENCIAL','confidentiality'=>'ALTA','integrity'=>'ALTA','availability'=>'MEDIA',
    'status'=>'ACTIVO','notes'=>'Planos de Ingeniería','version'=>null,
];
$event = [
    'type'=>'VERIFICACION','date'=>gmdate('Y-m-d'),'outcome'=>'PRESENTE','detail'=>null,
    'evidence'=>null,'vendor'=>null,'approvedBy'=>null,'controls'=>null,'assignmentId'=>null,'version'=>null,
];

$returnInputs = static function (string $assignment) use ($api,$data): array {
    $path = '/assets/assignments/'.$assignment.'/return';
    $context = $data($api('GET',$path));
    $prepare = ['version'=>null,'identityConfirmed'=>true,'responsibleId'=>$context['responsibleId'],'identifier'=>$context['identifiers'][0],
        'date'=>Inventory\operationalDate((new DateTimeImmutable('now',new DateTimeZone('America/Mexico_City')))->format('Y-m-d')),
        'condition'=>'BUENO','accessories'=>'Cargador verificado','damage'=>'Sin daños ni faltantes','backup'=>null];
    return [$path,$prepare];
};
$receiptFields = ['printed'=>true,'deliveredBy'=>'Quien entrega de prueba','receivedBy'=>'Quien recibe de prueba','evidence'=>'Comprobante con firmas'];

$phone = null;
$asset = null;
scenario('MariaDB seguimiento actual: excluye pendientes anteriores y muestra movimientos nuevos de equipos existentes', function () use ($api,$data,$migration) {
    $phone = $data($api('GET','/assets',[],['q'=>'TEL-PRUEBA-01'],true))['items'][0];
    $where = ['q'=>$phone['code'],'pending'=>'owner'];
    $cutoff = Inventory\ASSET_TRACKING_STARTED_UTC;
    $old = (new DateTimeImmutable($cutoff,new DateTimeZone('UTC')))->modify('-1 second')->format('Y-m-d H:i:s.u');
    $setCreated = $migration->prepare('UPDATE equipos SET creado_en=?,actualizado_en=actualizado_en WHERE id=?');
    try {
        $setCreated->execute([$old,$phone['id']]);
        check($data($api('GET','/assets',[],$where+['period'=>'actual']))['total']===0,
            'El equipo anterior queda fuera de los pendientes actuales.');
        check($data($api('GET','/assets',[],$where))['total']===1,'El equipo sigue en el registro anterior.');
        $setCreated->execute([$cutoff,$phone['id']]);
        check($data($api('GET','/assets',[],$where+['period'=>'actual']))['total']===1,
            'Las altas nuevas empiezan a generar pendientes.');
    } finally {
        $setCreated->execute([$phone['registeredAt'],$phone['id']]);
    }
    $returnPending = ['q'=>$phone['code'],'pending'=>'return','period'=>'actual'];
    $counts = $data($api('GET','/assets/pending',[],['period'=>'actual']));
    $draft = $migration->prepare('INSERT INTO activos_devoluciones(asignacion_id,datos,preparado_por,actualizado_en)
        SELECT ?,JSON_OBJECT(),id,? FROM usuarios WHERE nombre_usuario=?');
    $draft->execute([$phone['assignmentId'],$old,'modules-admin']);
    try {
        check($data($api('GET','/assets',[],$returnPending))['total']===0,'Excluye una devolución anterior sin cerrar.');
        $migration->prepare('UPDATE activos_devoluciones SET actualizado_en=? WHERE asignacion_id=?')
            ->execute([$cutoff,$phone['assignmentId']]);
        check($data($api('GET','/assets',[],$returnPending))['total']===1,'Una devolución nueva aparece aunque el equipo sea anterior.');
        $updated = $data($api('GET','/assets/pending',[],['period'=>'actual']));
        check($updated['return']===$counts['return']+1,'La tarjeta de devoluciones coincide con los registros activos.');
    } finally {
        $migration->prepare('DELETE FROM activos_devoluciones WHERE asignacion_id=?')->execute([$phone['assignmentId']]);
    }
    $insert = $migration->prepare('INSERT INTO auditoria_eventos(equipo_id,accion,entidad,motivo,ocurrido_en) VALUES (?,?,?,?,?)');
    $ids = [];
    try {
        foreach ([
            ['EQUIPO_ACTUALIZADO','equipos',$old],
            ['EQUIPO_ACTUALIZADO','equipos',$cutoff],
            ['LEGACY_IMPORTADO','bitacora_legacy',$cutoff],
        ] as [$action,$entity,$at]) {
            $insert->execute([$phone['id'],$action,$entity,'Fixture de corte 2026',$at]);
            $ids[] = $migration->lastInsertId();
        }
        $search = ['equipmentId'=>$phone['id'],'q'=>'Fixture de corte 2026'];
        $recent = $data($api('GET','/assets/trace',[],$search+['period'=>'actual']));
        check(array_column($recent['items'],'id')===[$ids[1]],'Incluye el evento en el límite sin arrastrar el legado.');
        check($data($api('GET','/assets/trace',[],$search+['period'=>'all']))['total']===3,'La consulta completa conserva los tres eventos.');
    } finally {
        $delete = $migration->prepare('DELETE FROM auditoria_eventos WHERE id=?');
        foreach ($ids as $id) { $delete->execute([$id]); }
    }
});
scenario('MariaDB activos: equipos previos, clasificación y vínculos con auditoría', function () use ($api,$data,$profile,$event,$migration,&$phone,&$asset) {
    $found = $data($api('GET','/assets',[],['q'=>'TEL-PRUEBA-01'],true));
    check($found['total'] === 1, 'Equipo anterior visible sin ficha de control.');
    $phone = $found['items'][0];
    $equipment = $api('GET','/equipment/'.$phone['id'])['body']->jsonSerialize();
    $filters = ['type'=>'TELEFONO','areaId'=>$equipment['areaId'],'responsibleId'=>$equipment['responsibleId']];
    $dashboard = $data($api('GET','/assets/dashboard',[],$filters,true));
    check($dashboard['total']>0 && $dashboard['total']===$dashboard['assigned'] && $dashboard['available']===0,'Cruza los tres filtros.');
    $listed = $data($api('GET','/assets',[],$filters+['scope'=>'equipment','pending'=>'assigned'],true));
    check($listed['total']===$dashboard['assigned'],'El enlace del dashboard conserva los filtros.');
    $pending = $data($api('GET','/assets/pending',[],[],true));
    check($pending['receipt'] > 0 && $pending['owner'] > 0, 'Pendientes sobre equipos existentes.');
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'pending'=>'receipt']))['total'] === 1, 'El contador y el filtro usan el mismo criterio.');
    check($api('GET','/assets',[],['pending'=>'invalido'])['status'] === 400, 'Filtros de pendientes validados.');
    check($phone['kind'] === 'equipo' && $phone['type'] === 'TELEFONO' && $phone['assignmentId'] !== null, 'Vínculo con el inventario.');
    check($api('POST','/assets',$profile,[],true)['status'] === 403, 'El lector no crea activos.');
    $asset = $data($api('POST','/assets',$profile),201);
    check($asset['confidentiality'] === 'ALTA' && $asset['owner'] === 'Ingeniería', 'Guarda clasificación e impacto.');
    check($asset['followup'] === 'nuevo' && $asset['registeredAt'] !== '' && $asset['arrivalDate'] === null,
        'Marca altas nuevas y no inventa la fecha de llegada.');
    $licenseEnd = (new DateTimeImmutable('today'))->modify('+45 days')->format('Y-m-d');
    $license = array_replace($profile,[
        'code'=>'LIC-PRUEBA-01','name'=>'Licencia de prueba','category'=>'SOFTWARE',
        'custodian'=>'Responsable de prueba','provider'=>'Proveedor ficticio',
        'licenseStart'=>(new DateTimeImmutable('today'))->format('Y-m-d'),'licenseEnd'=>$licenseEnd,
        'contractReference'=>'Contrato ficticio CT-01','confidentiality'=>null,'integrity'=>null,'availability'=>null,
    ]);
    $licenseRecord = $data($api('POST','/assets',$license),201);
    check($licenseRecord['category']==='SOFTWARE' && $licenseRecord['provider']==='Proveedor ficticio'
        && $licenseRecord['licenseEnd']===$licenseEnd && $licenseRecord['contractReference']==='Contrato ficticio CT-01',
        'Registra datos opcionales de licencia.');
    check($data($api('GET','/assets',[],['period'=>'nuevo','category'=>'SOFTWARE']))['total']===1,
        'Filtra licencias nuevas por etapa.');
    foreach (['licenses'=>1,'registry'=>0,'catalog'=>0] as $scope=>$total) {
        check($data($api('GET','/assets',[],['scope'=>$scope,'q'=>'LIC-PRUEBA-01']))['total']===$total,
            'La licencia se lista en su propia sección.');
    }
    check($data($api('GET','/assets/pending',[],['period'=>'nuevo']))['licenseReview']>0,
        'Muestra licencias con vencimiento próximo.');
    $data($api('POST','/assets/catalogo/'.$licenseRecord['id'].'/movements',$event),201);
    check($data($api('GET','/assets/movements',[],['q'=>'LIC-PRUEBA-01','period'=>'nuevo']))['total']===1,
        'Filtra movimientos por etapa de seguimiento.');
    $migration->prepare("UPDATE auditoria_eventos SET ocurrido_en=? WHERE accion='ACTIVO_CREADO' AND entidad='activos_control' AND entidad_id=?")
        ->execute([Inventory\ASSET_TRACKING_STARTED_UTC,$licenseRecord['id']]);
    $trace = $data($api('GET','/assets/trace',[],['q'=>$licenseRecord['name'],'period'=>'actual','type'=>'ALTA']));
    check($trace['total']===1 && $trace['items'][0]['kind']==='catalogo','El alta de la licencia aparece en el histórico nuevo.');
    $invalidLicense = array_replace($license,['code'=>'LIC-PRUEBA-02','licenseStart'=>$licenseEnd,
        'licenseEnd'=>(new DateTimeImmutable('today'))->format('Y-m-d')]);
    check($api('POST','/assets',$invalidLicense)['status']===400,'Rechaza vigencias invertidas.');
    check($api('POST','/assets',$profile)['status'] === 409, 'Código único.');
    $path = '/assets/catalogo/' . $asset['id'];
    $link = $data($api('POST',$path.'/links',['kind'=>'equipo','id'=>$phone['id']]),201);
    $detail = $data($api('GET',$path));
    check($detail['links'][0]['id'] === $link['id'] && !in_array('support',$detail['pending'],true), 'Apoyo vinculado y validado.');
    check($data($api('GET','/assets/equipo/'.$phone['id']))['links'][0]['direction'] === 'informacion', 'Enlace inverso.');
    check($api('POST',$path.'/links',['kind'=>'catalogo','id'=>$asset['id']])['status'] === 400, 'Rechaza información como apoyo.');
    $body = array_replace($profile,['version'=>$asset['version'],'owner'=>'IT']);
    $asset = $data($api('PATCH',$path,$body));
    check($api('PATCH',$path,$body)['status'] === 409 && $asset['owner'] === 'IT', 'Edición optimista.');
});

scenario('MariaDB trazabilidad: reasignaciones, responsables, líneas y coincidencias', function () use ($api,$data,$repo,$admin,$phone) {
    $list = $data($api('GET','/tracking',[],['mode'=>'reassignments','q'=>'TEL-PRUEBA-01']));
    check($list['total'] === 1 && $list['items'][0]['count'] >= 2, 'Dos responsables históricos.');
    $history = $data($api('GET','/tracking/detail',[],['mode'=>'reassignments','key'=>$phone['id']]));
    check($history['total'] >= 2 && $history['items'][0]['until'] === null && $history['items'][1]['until'] !== null, 'Desde y hasta por asignación.');
    check($data($api('GET','/tracking',[],['mode'=>'shared','q'=>'Responsable teléfono B']))['total'] === 1, 'Consulta de devoluciones.');
    $lines = $data($api('GET','/tracking',[],['mode'=>'lines']));
    check($lines['total'] === 1, 'Línea reutilizada.');
    $lineHistory = $data($api('GET','/tracking/detail',[],['mode'=>'lines','key'=>$lines['items'][0]['key']]));
    check($lineHistory['total'] === 2 && $lineHistory['items'][1]['until'] !== null, 'Fechas de la línea.');

    $options = $repo->equipmentOptions();
    $model = array_values(array_filter($options['catalogs']->models, static fn($item) => $item->type->value === 'PC' && $item->active))[0];
    $state = array_values(array_filter($options['states'], static fn(array $item) => $item['code'] === 'OPERATIVO'))[0];
    $body = [
        'type'=>'PC','modelId'=>$model->id,'stateId'=>$state['id'],'hostname'=>null,'description'=>null,'notes'=>null,
        'imeis'=>[],'line'=>null,'destination'=>null,'parentId'=>null,'version'=>null,
    ];
    foreach (['DUP-PRUEBA-123','DUPPRUEBA123'] as $code) {
        $data($api('POST','/equipment',$body + ['code'=>$code,'serial'=>null]),201);
    }
    $duplicates = $data($api('GET','/tracking',[],['mode'=>'matches','q'=>'DUPPRUEBA123']));
    check($duplicates['total'] === 1 && $duplicates['items'][0]['count'] === 2, 'Coincidencia sin fusionar.');
    check($data($api('GET','/tracking/detail',[],['mode'=>'matches','key'=>$duplicates['items'][0]['key']]))['total'] === 2, 'Identidades separadas.');
});

$transferEquipment = null;
scenario('MariaDB reporte: distingue primeras entregas de transferencias', function () use ($api,$data,$repo,&$transferEquipment) {
    $options = $repo->equipmentOptions();
    $model = array_values(array_filter($options['catalogs']->models, static fn($item) => $item->type->value === 'PC' && $item->active))[0];
    $state = array_column($options['states'],'id','code')['OPERATIVO'];
    $destination = static fn(string $name): array => [
        'areaId'=>$options['catalogs']->areas[0]->id,'locationId'=>$options['catalogs']->locations[0]->id,
        'responsibleId'=>null,'responsibleName'=>$name,
    ];
    $body = [
        'type'=>'PC','modelId'=>$model->id,'stateId'=>$state,'code'=>'REPORTE-TRANSFERENCIA',
        'serial'=>'SERIE-REPORTE-TRANSFERENCIA','hostname'=>null,'description'=>null,'notes'=>null,
        'imeis'=>[],'line'=>null,'parentId'=>null,'version'=>null,'destination'=>$destination('Custodio anterior de reporte'),
    ];
    $initial = $data($api('POST','/equipment',$body),201)['item']->jsonSerialize();
    $sameCustodian = array_replace($destination('Custodio anterior de reporte'),[
        'areaId'=>$options['catalogs']->areas[1]->id,
        'responsibleId'=>$initial['responsibleId'],
        'responsibleName'=>null,
    ]);
    $moved = $data($api('POST','/equipment',array_replace($body,['destination'=>$sameCustodian])),200)['item']->jsonSerialize();
    check($moved['responsibleId'] === $initial['responsibleId'], 'Cambiar de área conserva el custodio.');
    $warehouse = $data($api('POST','/equipment',array_replace($body,[
        'stateId'=>array_column($options['states'],'id','code')['ALMACEN'],
    ])),200)['item']->jsonSerialize();
    check($warehouse['responsibleId'] === null, 'El periodo en almacén no tiene custodio.');
    $transferEquipment = $data($api('POST','/equipment',array_replace($body,[
        'destination'=>$destination('Custodio nuevo de reporte'),
    ])),200)['item']->jsonSerialize();
    check($initial['id'] === $transferEquipment['id'] && $initial['responsibleId'] !== $transferEquipment['responsibleId'],
        'El equipo conserva su identidad y cambia de custodio.');
    $data($api('POST','/equipment',array_replace($body,[
        'code'=>'REPORTE-PRIMERA-ENTREGA','serial'=>'SERIE-REPORTE-PRIMERA-ENTREGA',
        'destination'=>$destination('Custodio de primera entrega'),
    ])),201);
});

scenario('MariaDB trazabilidad: filtra usuario, serial o IMEI y área en todas las páginas', function () use ($api,$data,$repo,$migration,$transferEquipment) {
    $areas = $repo->equipmentOptions()['catalogs']->areas;
    $groups = $data($api('GET','/tracking',[],['mode'=>'reassignments','q'=>'Custodio anterior de reporte']));
    $group = array_values(array_filter($groups['items'],fn(array $item): bool => $item['key']===$transferEquipment['id']));
    check(count($group)===1 && $group[0]['title']===$transferEquipment['model'] && $group[0]['detail']==='SERIE-REPORTE-TRANSFERENCIA',
        'Busca por responsable y presenta el modelo y la serie del equipo.');
    $history = $data($api('GET','/history',[],['q'=>'Custodio anterior de reporte']));
    check(count(array_filter($history['items'],fn(array $item): bool => $item['equipmentId']===$transferEquipment['id']
        && $item['equipmentModel']===$transferEquipment['model']))>0, 'El histórico busca personas y devuelve el modelo.');
    $options=$data($api('GET','/assets/trace/options'));
    check(in_array('Custodio anterior de reporte',$options['users']['items'],true), 'La lista incluye responsables registrados.');
    check(in_array('SERIE-REPORTE-TRANSFERENCIA',$options['serials']['items'],true), 'La lista incluye seriales.');
    check(in_array($areas[1]->name,$options['areas']['items'],true), 'La lista incluye áreas.');
    $filters = ['serial'=>'SERIE-REPORTE-TRANSFERENCIA','user'=>'Custodio anterior',
        'area'=>$areas[1]->name,'order'=>'oldest'];
    $result = $data($api('GET','/assets/trace',[],$filters));
    check($result['total']>0, 'La combinación encuentra el área registrada en el cambio.');
    foreach ($result['items'] as $item) {
        check($item['assetId']===$transferEquipment['id'] && $item['serial']==='SERIE-REPORTE-TRANSFERENCIA',
            'La serie pertenece al equipo correcto.');
        check(str_contains($item['from'] ?? '', 'Custodio anterior') ||
            str_contains($item['to'] ?? '', 'Custodio anterior') ||
            str_contains($item['actor'] ?? '', 'Custodio anterior'), 'El usuario coincide.');
        check(in_array($areas[1]->name,[$item['oldArea'],$item['newArea'],$item['currentArea']],true),
            'El área corresponde al cambio o se identifica como área actual.');
    }
    check($data($api('GET','/assets/trace',[],['serial'=>'SERIE-REPORTE-TRANSFERENCIA','user'=>'Persona inexistente']))['total']===0,
        'Los filtros se combinan.');
    check($data($api('GET','/assets/trace',[],['user'=>'%']))['total']===0, 'La búsqueda trata los comodines como texto.');
    check($api('GET','/assets/trace',[],['order'=>'incorrecto'])['status']===400, 'Orden validado.');
    $multi = $data($api('GET','/assets/trace',[],[
        'users'=>json_encode(['Persona inexistente','Custodio anterior de reporte']),
        'serials'=>json_encode(['SERIE-INEXISTENTE','SERIE-REPORTE-TRANSFERENCIA']),
        'areas'=>json_encode([$areas[1]->name]),
    ]));
    check($multi['total']>0, 'Acepta varios valores por columna y combina las columnas.');
    foreach ($multi['items'] as $item) {
        check($item['serial']==='SERIE-REPORTE-TRANSFERENCIA', 'La selección no incluye otros seriales.');
    }
    check($api('GET','/assets/trace',[],['users'=>'[1]'])['status']===400, 'Rechaza valores de filtro no textuales.');
    check($api('GET','/assets/trace',[],['areas'=>json_encode(array_fill(0,11,'Área'))])['status']===400,
        'Limita el número de valores por filtro.');
    $migration->prepare("INSERT INTO auditoria_eventos(equipo_id,accion,entidad,despues)
        VALUES (?,'LEGACY_IMPORTADO','bitacora_legacy',?)")->execute([
            $transferEquipment['id'],json_encode(['fechaOriginal'=>'2025-01-04 08:00:00.123','cuentaOriginal'=>'Cuenta anterior de prueba']),
        ]);
    $legacy = $data($api('GET','/assets/trace',[],[
        'equipmentId'=>$transferEquipment['id'],'from'=>'2025-01-04','to'=>'2025-01-04','type'=>'LEGADO',
    ],true));
    check($legacy['total']===1 && $legacy['items'][0]['actor']==='Cuenta anterior de prueba'
        && $legacy['items'][0]['date']==='2025-01-04','Incluye el historial vinculado con su fecha original.');
    check($api('GET','/assets/trace',[],['from'=>'2025-02-30'])['status']===400,'Rechaza fechas inválidas.');
    check($api('GET','/assets/trace',[],['equipmentId'=>'invalido'])['status']===400,'Valida el enlace desde la ficha.');
});

scenario('MariaDB devolución de accesorios: usa serie si existe y el modelo si falta', function () use ($api,$data,$repo,$returnInputs) {
    $catalogs = $repo->catalogs();
    $model = array_values(array_filter($catalogs->models, static fn($item) => $item->type->value === 'OTRO' && $item->active))[0];
    $state = array_values(array_filter($repo->equipmentOptions()['states'], static fn(array $item): bool => $item['code'] === 'OPERATIVO'))[0];
    $body = ['type'=>'OTRO','code'=>null,'serial'=>null,'modelId'=>$model->id,'stateId'=>$state['id'],
        'hostname'=>null,'description'=>'Descripción del accesorio','notes'=>null,'imeis'=>[],'line'=>null,
        'destination'=>['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
            'responsibleId'=>null,'responsibleName'=>'Custodia de accesorio de prueba'],'parentId'=>null,'version'=>null];
    foreach (['000SERIE-ACCESORIO',null] as $serial) {
        $created = $data($api('POST','/equipment',array_replace($body,['serial'=>$serial])),201)['item'];
        $equipment = $created->jsonSerialize();
        $assignment = $equipment['responsibles'][0]['assignmentId'];
        [$path,$prepare] = $returnInputs($assignment);
        $info = $data($api('GET',$path));
        check($info['identifierLabel']===($serial===null ? 'Id del equipo' : 'Número de serie'),'Etiqueta coherente con la serie del accesorio.');
        $expected = $serial ?? $equipment['id'];
        check($info['identifiers']===[$expected],'El checklist expone la serie guardada o usa el Id interno.');
        check($api('POST',$path,array_replace($prepare,['identifier'=>'SERIE-DISTINTA']))['status']===409,'Un identificador incorrecto no se acepta.');
        $draft = $data($api('POST',$path,array_replace($prepare,['identifier'=>strtolower($expected)])))['draft'];
        check($draft['checklist']['identifier']===$expected,'Guarda el identificador canónico en el acta.');
    }
});

scenario('MariaDB responsables compartidos: devolución y baja de una persona conservan a las demás', function () use ($repo,$data) {
    $session=callApi($repo,'/auth/login',['username'=>'compartidos-admin','password'=>TEST_PASSWORD],null,['ip'=>'127.0.0.116']);
    check($session['status']===200,'sesión aislada');
    $request=static fn(string $method,string $path,array $body=[],array $query=[]) =>
        callApi($repo,$path,$body,$session,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.116']);
    $page=$data($request('GET','/equipment',[],['q'=>'SERIAL-COMPARTIDO-PRUEBA']));
    $equipment=$page['items'][0]->jsonSerialize();
    $people=array_column($equipment['responsibles'],null,'name');
    $a=$people['Persona compartida A'];$b=$people['Persona compartida B'];
    $departure=$data($request('POST','/assets/departures',['responsibleId'=>$a['id'],'folio'=>'COMPARTIDO-RH']));
    check(count(array_filter($departure['items'],static fn($item)=>$item['assignmentId']===$a['assignmentId']))===1,
        'la baja incluye la asignación propia');
    $filter=$data($request('GET','/assets',[],['responsibleId'=>$b['id'],'q'=>'SHARED-FIXTURE']));
    check($filter['total']===1,'el filtro encuentra al otro responsable');
    $path='/assets/assignments/'.$a['assignmentId'].'/return';
    $draft=$data($request('POST',$path,[
        'version'=>null,'identityConfirmed'=>true,'responsibleId'=>$a['id'],'identifier'=>'SERIAL-COMPARTIDO-PRUEBA',
        'date'=>Inventory\operationalDate((new DateTimeImmutable('now',new DateTimeZone('America/Mexico_City')))->format('Y-m-d')),
        'condition'=>'BUENO','accessories'=>'Cargador y accesorios completos','damage'=>'Sin daños','backup'=>null,'completeness'=>'COMPLETO',
    ]));
    check($draft['otherResponsibles']===1 && $draft['draft']['checklist']['completeness']==='COMPLETO',
        'se registra el estado de entrega y se informa que hay otra persona');
    $printed=$data($request('POST',$path.'/print',['version'=>$draft['draft']['version']]));
    $done=$data($request('POST',$path.'/complete',['version'=>$printed['draft']['version'],'printed'=>true,
        'deliveredBy'=>'Persona compartida A','receivedBy'=>'TI de prueba','evidence'=>'Folio compartido']));
    check(!$done['active'],'la asignación de quien entregó queda cerrada');
    $response=$request('GET','/equipment/'.$equipment['id']);
    check($response['status']===200,'el equipo sigue disponible para consulta');
    $remaining=$response['body']->jsonSerialize();
    check(count($remaining['responsibles'])===1 && $remaining['responsibles'][0]['id']===$b['id'] &&
        $remaining['responsibles'][0]['assignmentId']===$b['assignmentId'],'la otra persona conserva la misma asignación');
});

scenario('MariaDB activos: pérdida, robo y reparación se registran con sus datos', function () use ($api,$data,$event,$transferEquipment) {
    $url = '/assets/equipo/' . $transferEquipment['id'] . '/movements';
    $incident = array_replace($event,['type'=>'INCIDENTE','outcome'=>'ROBO','detail'=>null]);
    check($api('POST',$url,$incident)['status'] === 400, 'El incidente requiere describir las acciones.');
    $saved = $data($api('POST',$url,array_replace($incident,[
        'detail'=>'Se reportó al equipo de seguridad.','evidence'=>'Ticket de prueba INC-01',
    ])),201);
    check($saved['type'] === 'INCIDENTE' && $saved['outcome'] === 'ROBO' && $saved['evidence'] === 'Ticket de prueba INC-01',
        'Conserva el incidente y su referencia.');
    $lost = $data($api('POST',$url,array_replace($incident,[
        'outcome'=>'PERDIDA','detail'=>'Se notificó la pérdida.','evidence'=>'Ticket de prueba INC-02',
    ])),201);
    check($lost['type'] === 'INCIDENTE' && $lost['outcome'] === 'PERDIDA' && $lost['evidence'] === 'Ticket de prueba INC-02',
        'Conserva el reporte de pérdida y su referencia.');
    $repair = array_replace($event,['type'=>'REPARACION','outcome'=>'ENVIADO','vendor'=>null,'approvedBy'=>null]);
    check($api('POST',$url,$repair)['status'] === 400, 'El envío requiere proveedor y autorización.');
    check($api('POST',$url,array_replace($repair,['vendor'=>'Proveedor de prueba']))['status'] === 400,
        'El envío requiere quién autorizó.');
    $saved = $data($api('POST',$url,array_replace($repair,[
        'vendor'=>'Proveedor de prueba','approvedBy'=>'Coordinación de prueba','evidence'=>'Orden de prueba REP-01',
    ])),201);
    check($saved['vendor'] === 'Proveedor de prueba' && $saved['approvedBy'] === 'Coordinación de prueba',
        'Conserva proveedor y autorización.');
    $received = $data($api('POST',$url,array_replace($repair,[
        'outcome'=>'RECIBIDO','vendor'=>'Proveedor de prueba','evidence'=>'Orden de prueba REP-01',
    ])),201);
    check($received['outcome'] === 'RECIBIDO', 'Registra la recepción del proveedor.');
});

scenario('MariaDB activos: evidencia, revisión de seguridad y devolución transaccional', function () use ($api,$data,$event,$returnInputs,$receiptFields,$repo,$admin,&$phone) {
    $path = '/assets/equipo/' . $phone['id'];
    $url = $path . '/movements';
    $receipt = array_replace($event,['type'=>'RECEPCION','outcome'=>'FIRMADA','assignmentId'=>$phone['assignmentId']]);
    check($api('POST',$url,$receipt)['status'] === 400, 'Recepción exige evidencia.');
    $data($api('POST',$url,array_replace($receipt,['evidence'=>'Resguardo firmado de prueba'])),201);
    check(!in_array('receipt',$data($api('GET',$path))['pending'],true), 'La recepción con evidencia cubre esta asignación.');
    $data($api('POST',$url,$event),201);
    check($data($api('GET',$path))['asset']['lastVerified'] === $event['date'], 'Fecha de verificación confirmada.');
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'verification'=>'due']))['total'] === 0, 'Verificación vigente.');
    $data($api('POST',$url,array_replace($event,['outcome'=>'NO_LOCALIZADO'])),201);
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'verification'=>'due']))['total'] === 1, 'La última verificación requiere seguimiento.');
    $controls = array_fill_keys(Inventory\ASSET_CONTROLS,'VERIFICADO');
    $security = array_replace($event,['type'=>'SEGURIDAD','outcome'=>'REVISADO','controls'=>$controls]);
    $review = $data($api('POST',$url,$security),201);
    $movement = $data($api('GET','/assets/movements/'.$review['id'],[],[],true));
    check($movement['controls']===$controls && $movement['assetId']===$phone['id'],'El detalle conserva los datos del movimiento.');
    $unified = $data($api('GET','/assets/trace',[],['equipmentId'=>$phone['id'],'evidence'=>'missing','type'=>'SEGURIDAD']));
    check($unified['total']===1 && $unified['items'][0]['id']===$review['id']
        && $unified['items'][0]['source']==='movimiento','El mismo historial encuentra movimientos sin referencia por equipo.');
    check($review['controls'] === $controls, 'Controles persistidos.');
    check(in_array('security',$data($api('GET',$path))['pending'],true), 'La revisión queda pendiente de evidencia.');
    $evidence = ['previousEvidence'=>null,'evidence'=>'Ticket de prueba SEC-01'];
    $evidenceUrl = '/assets/movements/' . $review['id'] . '/evidence';
    check($api('PATCH',$evidenceUrl,$evidence,[],true)['status'] === 403, 'Solo los editores adjuntan referencias.');
    check($data($api('PATCH',$evidenceUrl,$evidence))['evidence'] === $evidence['evidence'], 'Referencia guardada.');
    check($data($api('PATCH',$evidenceUrl,$evidence))['evidence'] === $evidence['evidence'], 'Reintento sin duplicar.');
    check($api('PATCH',$evidenceUrl,['previousEvidence'=>null,'evidence'=>'Otra referencia'])['status'] === 409, 'Una referencia vigente no se sobrescribe por error.');
    check(!in_array('security',$data($api('GET',$path))['pending'],true), 'Controles resueltos con referencia.');
    check($data($api('GET','/assets/movements',[],['type'=>'SEGURIDAD','evidence'=>'missing']))['total'] === 0, 'El movimiento sale del filtro sin evidencia.');
    $history = $data($api('GET','/history',[],['entity'=>'activos','q'=>'ACTIVO_EVIDENCIA_ACTUALIZADA']));
    check($history['total'] === 1, 'La referencia queda auditada una sola vez.');
    check($data($api('GET','/assets/movements',[],['type'=>'SEGURIDAD']))['total'] === 1, 'Filtro global.');
    $ret = array_replace($event,['type'=>'DEVOLUCION','outcome'=>'RECIBIDO','assignmentId'=>$phone['assignmentId'],'evidence'=>'Devolución de prueba']);
    check($api('POST',$url,$ret)['status'] === 409, 'La recepción de equipos requiere el checklist.');
    [$return,$prepare] = $returnInputs($phone['assignmentId']);
    $prepare += ['completeness'=>'COMPLETO','handover'=>[
        'reset'=>'REALIZADO','review'=>'REALIZADO','credentialChange'=>'REALIZADO','documents'=>'Resguardo y acuse de prueba','destination'=>'ALMACEN',
    ]];
    check($api('POST',$return,array_replace($prepare,['identityConfirmed'=>false]))['status']===400,'Identidad obligatoria.');
    $wrongIdentifier = $api('POST',$return,array_replace($prepare,['identifier'=>'IMEI-INCORRECTO']));
    check($wrongIdentifier['status']===409 && str_contains($wrongIdentifier['body']['message'],'IMEI capturado'),'Distingue el IMEI de la identidad.');
    $wrongPerson = $api('POST',$return,array_replace($prepare,['responsibleId'=>'999999999']));
    check($wrongPerson['status']===409 && str_contains($wrongPerson['body']['message'],'persona seleccionada'),'Distingue la identidad del IMEI.');
    check($api('POST',$return,array_replace($prepare,['damage'=>'']))['status']===400,'Inspección obligatoria.');
    check($api('POST',$return,array_replace($prepare,['completeness'=>'INCOMPLETO']))['status']===400,'Una entrega incompleta no queda disponible.');
    check($api('POST',$return,array_replace_recursive($prepare,['handover'=>['reset'=>'PENDIENTE']]))['status']===400,'El reset pendiente impide ofrecerlo como disponible.');
    check($api('POST',$return,array_replace_recursive($prepare,['handover'=>['review'=>'PENDIENTE']]))['status']===400,'La revisión pendiente impide ofrecerlo como disponible.');
    check($api('POST',$return,array_replace_recursive($prepare,['handover'=>['review'=>'TAL VEZ']]))['status']===400,'La revisión solo acepta resultados válidos.');
    $incomplete = array_replace_recursive($prepare,[
        'completeness'=>'INCOMPLETO','damage'=>'Falta cargador','valuation'=>['amount'=>'650','currency'=>'MXN'],
        'handover'=>['destination'=>'MANTENIMIENTO'],
    ]);
    $draft = $data($api('POST',$return,$incomplete))['draft'];
    check($draft['checklist']['valuation']===['amount'=>'650.00','currency'=>'MXN'],'Conserva la valuación como decimal exacto.');
    $receipt = $receiptFields+['version'=>$draft['version']];
    check($api('POST',$return.'/complete',$receipt)['status']===409,'Exige abrir el comprobante para imprimir.');
    check($data($api('GET','/assets',[],['pending'=>'return','q'=>$phone['code']]))['total']===1,'Muestra devoluciones sin cerrar.');
    $data($api('POST',$return.'/print',['version'=>$draft['version']]));
    $updated = $data($api('POST',$return,array_replace($prepare,['version'=>$draft['version'],'damage'=>'Desgaste registrado'])))['draft'];
    check(!$updated['printed'] && $updated['version']!==$draft['version'],'Editar requiere imprimir la revisión nueva.');
    $receipt['version'] = $updated['version'];
    $data($api('POST',$return.'/print',['version'=>$updated['version']]));
    $bytes = "%PDF-1.4\n% Prueba de entrega firmada\n%%EOF\n";
    $signedFields = array_replace(array_diff_key($receipt,['evidence'=>true]),['printed'=>'1']);
    $closeWithPdf = static fn(string $file,array $headers = []): array => callApi($repo,$return.'/complete',[],$admin,[
        'method'=>'POST','headers'=>['content-type'=>'multipart/form-data; boundary=fixture']+$headers,
        'returnFields'=>$signedFields,'readReturnPdf'=>static fn(): string => $file,
    ]);
    check($closeWithPdf($bytes,['x-csrf-token'=>'incorrecto'])['status']===403,'El cierre con PDF exige CSRF.');
    check($closeWithPdf('archivo inválido')['status']===415,'Un archivo inválido no cierra la devolución.');
    check($data($api('GET',$return))['active']===true,'La devolución sigue disponible tras rechazar el PDF.');
    $finished = $data($closeWithPdf($bytes))['draft'];
    check($finished['receipt']['evidence']==='Acta de devolución firmada (PDF)','El PDF queda asentado como documento de cierre.');
    check($finished['movementId']!==null && $finished['checklist']['responsible']===$phone['custodian'], 'Custodio anterior conservado.');
    $returned = $data($api('GET',$path))['asset'];
    check($returned['custodian']===null && $returned['status']==='ALMACEN', 'Cierra la custodia y envía a almacén.');
    check($data($api('GET','/assets',[],['pending'=>'available','q'=>$phone['code']]))['total']===1,'El equipo aparece en Disponibles.');
    $attachment = '/assets/movements/'.$finished['movementId'].'/attachment';
    $upload = static fn(string $pdf): array => callApi($repo,$attachment,[],$admin,[
        'method'=>'POST','headers'=>['content-type'=>'application/pdf'],'body'=>$pdf,
    ]);
    check($api('GET',$attachment,[],[],true)['status']===403,'Solo editores consultan documentos.');
    check($upload('archivo ilegible')['status']===415,'No acepta archivos que no sean PDF.');
    foreach (['/JavaScript'=>'/S /JavaScript /JS (app.alert(1))','nombre escapado'=>'/S /J#61vaScript','adjunto'=>'/Type /EmbeddedFile','cifrado'=>'/Encrypt 7 0 R','lanzador'=>'/S /Launch'] as $label=>$active) {
        check($upload("%PDF-1.4\n1 0 obj << ".$active." >> endobj\n%%EOF\n")['status']===415,'Rechaza un PDF con contenido activo ('.$label.').');
    }
    Inventory\validEvidencePdf("%PDF-1.4\n1 0 obj << /Type /Catalog /Title (JavaScript y Encrypt en texto) >> endobj\n%%EOF\n");
    check($data($api('GET',$attachment))['attached']===true,'La evidencia aparece en el movimiento sin volver a cargarla.');
    check($upload($bytes)['status']===201 && $upload($bytes)['status']===201,'Carga PDF con reintento idempotente.');
    $download = $api('GET',$attachment,[],['download'=>'1']);
    check($download['status']===200 && $download['body']->bytes===$bytes
        && str_starts_with($download['headers']['Content-Disposition'],'attachment;'),'Descarga autorizada y bytes íntegros.');
    check($data($closeWithPdf($bytes))['draft']['movementId']===$finished['movementId'],'Reintento sin duplicar.');
    check($closeWithPdf(str_replace('firmada','alternativa',$bytes))['status']===409,'El reintento no reemplaza el acta archivada.');
    check($data($api('GET',$url))['total'] === 5, 'Movimientos completos.');
});

scenario('MariaDB activos: disposición posterior a la baja y Excel con nueve pestañas', function () use ($api,$data,$profile,$event,$asset,$migration) {
    $path = '/assets/catalogo/' . $asset['id'];
    $disposal = array_replace($event,['type'=>'DISPOSICION','outcome'=>'DESECHO_CERTIFICADO','evidence'=>'Acta de prueba']);
    check($api('POST',$path.'/movements',$disposal)['status'] === 409, 'Disposición requiere baja.');
    $data($api('PATCH',$path,array_replace($profile,['status'=>'BAJA','version'=>$asset['version'],'custodian'=>null])));
    check(in_array('disposal',$data($api('GET',$path))['pending'],true), 'La baja queda pendiente de disposición.');
    $data($api('POST',$path.'/movements',$disposal),201);
    check(!in_array('disposal',$data($api('GET',$path))['pending'],true), 'La disposición con evidencia resuelve la brecha.');
    check($api('GET','/assets/report',[],[],true)['status'] === 403, 'Descarga protegida.');
    $response = $api('GET','/assets/report');
    check($response['status'] === 200 && $response['headers']['Content-Type'] === Inventory\ASSET_WORKBOOK_MIME, 'MIME de Excel.');
    check((int)$migration->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion='EXPORTACION_EXCEL' AND entidad_id='equipos'")->fetchColumn()>=1
        && $api('GET','/assets/report',[],[],true)['status'] === 403,'La descarga completa de Excel queda auditada y una cuenta de consulta no puede hacerla.');
    $bytes = $response['body']->bytes;
    $temp = tempnam(sys_get_temp_dir(), 'test-asset-xlsx-');
    file_put_contents($temp,$bytes);
    try {
        $zip = new ZipArchive();
        check($zip->open($temp) === true, 'ZIP válido.');
        check(substr_count($zip->getFromName('xl/workbook.xml'),'<sheet ') === 10, 'Diez pestañas de equipos.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet2.xml'),'r="AA1"'), 'Exporta correctamente columnas posteriores a Z.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet1.xml'),'Equipos registrados') && !str_contains($zip->getFromName('xl/workbook.xml'),'Licencias'), 'El Excel de equipos no mezcla licencias.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet9.xml'),'Transferencia'), 'Movimientos completos.');
        $xml = $zip->getFromName('xl/worksheets/sheet2.xml');
        check(str_contains($xml,'=Prueba de texto') && !str_contains($xml,'<f>'), 'Datos tratados como texto literal.');
        check(str_contains($xml,'>Marca<') && str_contains($xml,'>Modelo<'), 'El registro separa marca y modelo.');
        check(str_contains($xml,'Activos de apoyo') && str_contains($xml,'000000000000001'), 'Relaciones de apoyo e IMEI en el registro.');
        $transfers = $zip->getFromName('xl/worksheets/sheet4.xml');
        check(str_contains($transfers,'Resguardo firmado de prueba'), 'Evidencia vinculada a la asignación.');
        check(preg_match('/<c r="J\d+" s="[45]"><v>\d{5}(?:\.\d+)?<\/v><\/c>/',$transfers) === 1, 'Las fechas se exportan como fechas de Excel.');
        check(str_contains($transfers,'REPORTE-TRANSFERENCIA') && str_contains($transfers,'Custodio anterior de reporte') &&
            str_contains($transfers,'Custodio nuevo de reporte'), 'La transferencia muestra ambos custodios.');
        check(substr_count($transfers,'REPORTE-TRANSFERENCIA') === 1,
            'El cambio de área y el periodo en almacén no crean transferencias adicionales.');
        check(!str_contains($transfers,'REPORTE-PRIMERA-ENTREGA'), 'La primera entrega no aparece como transferencia.');
        check(!str_contains($transfers,'SHARED-FIXTURE'), 'Compartir un equipo no se presenta como transferencia.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet10.xml'),'REPORTE-PRIMERA-ENTREGA'),
            'El historial conserva la asignación inicial.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet6.xml'),'Acta de prueba'), 'Evidencia de disposición.');
        $zip->close();
        $licensesResponse = $api('GET','/assets/report',[],['type'=>'licencias']);
        check($licensesResponse['status'] === 200, 'Excel de licencias.');
        file_put_contents($temp,$licensesResponse['body']->bytes);
        check($zip->open($temp) === true && str_contains($zip->getFromName('xl/workbook.xml'),'name="Licencias"')
            && !str_contains($zip->getFromName('xl/workbook.xml'),'name="Activos"')
            && str_contains($zip->getFromName('xl/worksheets/sheet1.xml'),'Proveedor ficticio')
            && str_contains($zip->getFromName('xl/worksheets/sheet1.xml'),'Contrato ficticio CT-01'), 'Exporta solo los datos de licencias.');
        $zip->close();
        check($api('GET','/assets/report',[],['type'=>'otro'])['status'] === 400, 'Tipo de Excel inválido.');
        if (getenv('TEST_ASSET_REPORT')) { file_put_contents(getenv('TEST_ASSET_REPORT'),$bytes); }
    } finally { unlink($temp); }
});

scenario('MariaDB bajas: revisiones auditadas y devolución de la asignación exacta', function () use ($api,$data,$repo,$config,$event,$returnInputs,$receiptFields) {
    $options = $repo->equipmentOptions();
    $model = array_values(array_filter($options['catalogs']->models, static fn($item) => $item->type->value === 'PC' && $item->active))[0];
    $state = array_column($options['states'],'id','code')['OPERATIVO'];
    $create = static function (string $serial, string $name, int $status = 201) use ($api,$data,$options,$model,$state): array {
        return $data($api('POST','/equipment',[
            'type'=>'PC','modelId'=>$model->id,'stateId'=>$state,'code'=>null,'serial'=>$serial,'hostname'=>null,
            'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'parentId'=>null,'version'=>null,
            'destination'=>['areaId'=>$options['catalogs']->areas[0]->id,'locationId'=>$options['catalogs']->locations[0]->id,
                'responsibleId'=>null,'responsibleName'=>$name],
        ]),$status)['item']->jsonSerialize();
    };
    $person = 'Responsable baja de prueba';
    $equipment = $create('BAJA-PRUEBA-1',$person);
    $reassigned = $create('BAJA-PRUEBA-2',$person);
    $endpoint = '/assets/departures';
    $input = ['responsibleId'=>$equipment['responsibleId'],'folio'=>'RH-PRUEBA-01'];
    check($api('GET',$endpoint,[],[],true)['status'] === 403, 'Los expedientes requieren acceso de edición.');
    $opened = $data($api('POST',$endpoint,$input));
    check($opened['departure']['pending'] === 3, 'Dos equipos y retiro de accesos.');
    $id = $opened['departure']['id'];
    $url = $endpoint . '/' . $id;
    check($data($api('POST',$endpoint,$input))['departure']['id'] === $id, 'El folio y la persona identifican el expediente.');
    check($api('POST',$url.'/close')['status'] === 409, 'Impide cierre con tareas pendientes.');
    $items = array_column($opened['items'], null, 'equipmentId');
    $first = $items[$equipment['id']];
    $second = $items[$reassigned['id']];
    $access = array_values(array_filter($opened['items'], static fn(array $item): bool => $item['type'] === 'ACCESOS'))[0];
    $added = $data($api('POST',$url.'/items',['concept'=>'Gafete de prueba']));
    $badge = end($added['items']);
    check($data($api('POST',$url.'/items',['concept'=>'Gafete de prueba']))['departure']['pending'] === 4, 'El reintento no agrega otro gafete.');

    $resolve = static fn(array $item, string $outcome, string $evidence, ?string $sap = null): array =>
        $api('PATCH',$url.'/items/'.$item['id'],['outcome'=>$outcome,'date'=>$event['date'],'evidence'=>$evidence,'sap'=>$sap]);
    check($resolve($access,'COMPLETADO','Sin confirmar SAP')['status']===400,'El cierre exige confirmación manual de SAP.');
    check($resolve($first,'COMPLETADO','Sin checklist')['status']===409,'El expediente exige el flujo con checklist.');
    [$return,$prepare] = $returnInputs($first['assignmentId']);
    $draft = $data($api('POST',$return,$prepare+['completeness'=>'COMPLETO','handover'=>[
        'reset'=>'REALIZADO','credentialChange'=>'REALIZADO','documents'=>'Prueba','destination'=>'ALMACEN']]))['draft'];
    $data($api('POST',$return.'/print',['version'=>$draft['version']]));
    $receipt = $receiptFields+['version'=>$draft['version']];
    $equipmentRoute = '/assets/equipo/' . $equipment['id'];
    $pdo = new PDO('mysql:host='.$config['host'].';port='.$config['port'].';dbname='.$config['database'],
        $config['user'],$config['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $pdo->exec("CREATE TRIGGER test_departure_rollback BEFORE UPDATE ON activos_salida_items FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture rollback'");
    try {
        check($api('POST',$return.'/complete',$receipt)['status'] === 503, 'Simula el fallo al resolver el punto.');
        check($data($api('GET',$equipmentRoute))['asset']['assignmentId'] === $first['assignmentId'], 'El fallo conserva la asignación.');
        check($data($api('GET',$equipmentRoute.'/movements'))['total'] === 0, 'El fallo revierte el movimiento.');
    } finally { $pdo->exec('DROP TRIGGER test_departure_rollback'); }

    $data($api('POST',$return.'/complete',$receipt));
    $resolved = $data($api('GET',$url));
    $movement = array_column($resolved['items'],null,'id')[$first['id']]['movementId'];
    check($movement !== null && $data($api('GET',$equipmentRoute))['asset']['custodian'] === null, 'Resuelve el punto y cierra la custodia.');
    $data($api('POST',$return.'/complete',$receipt));
    check($data($api('GET',$equipmentRoute.'/movements'))['total'] === 1, 'Un reintento no duplica la devolución.');

    $newCustodian = $create('BAJA-PRUEBA-2','Otro custodio de prueba',200);
    check($resolve($second,'COMPLETADO','Sin devolución')['status'] === 409, 'No cierra la asignación de otro custodio.');
    $data($resolve($second,'EXCEPCION','Reasignado antes de la devolución · Ticket PR-02'));
    check($data($api('GET','/assets/equipo/'.$reassigned['id']))['asset']['custodian'] === $newCustodian['responsible'], 'El nuevo custodio permanece.');
    $data($resolve($access,'COMPLETADO','Ticket de retiro ACC-01','BLOQUEADO'));
    $data($resolve($badge,'COMPLETADO','Acta de recepción de gafete'));

    $late = $create('BAJA-PRUEBA-3',$person);
    check($api('POST',$url.'/close')['status'] === 409, 'Detecta una asignación agregada durante el expediente.');
    $sync = $data($api('POST',$url.'/sync'));
    $lateItem = array_column($sync['items'],null,'equipmentId')[$late['id']];
    [$return,$prepare] = $returnInputs($lateItem['assignmentId']);
    $draft = $data($api('POST',$return,$prepare+['completeness'=>'COMPLETO','handover'=>[
        'reset'=>'REALIZADO','credentialChange'=>'REALIZADO','documents'=>'Prueba','destination'=>'ALMACEN']]))['draft'];
    $data($api('POST',$return.'/print',['version'=>$draft['version']]));
    $existing = $data($api('POST',$return.'/complete',$receiptFields+['version'=>$draft['version']]))['draft'];
    $linked = $data($api('GET',$url));
    check(array_column($linked['items'],null,'id')[$lateItem['id']]['movementId'] === $existing['movementId'], 'Vincula la devolución de la misma asignación.');
    $closed = $data($api('POST',$url.'/close'));
    check($closed['departure']['closedAt'] !== null && $closed['departure']['pending'] === 0, 'El expediente cierra con la evidencia registrada.');
    check($api('POST',$url.'/items',['concept'=>'Tardío'])['status'] === 409, 'Cierre conserva el expediente.');
    check($data($api('GET',$endpoint,[],['status'=>'closed','q'=>'RH-PRUEBA-01']))['total'] === 1, 'Consulta expedientes cerrados por folio.');
    $audit = $data($api('GET','/history',[],['entity'=>'activos','q'=>'BAJA_PERSONAL_CERRADA']));
    check($audit['total'] === 1 && $audit['items'][0]['entityId'] === $id, 'Cierre en el histórico.');
});

scenario('MariaDB PDF firmados: autorización, integridad y vinculación con el custodio exacto', function () use ($config,$api,$data,$phone,$admin,$reader) {
    $directory = tempnam(sys_get_temp_dir(),'signed-inventory-');
    if ($directory === false || !unlink($directory) || !mkdir($directory,0700)) { throw new RuntimeException('Directorio temporal.'); }
    $storage = new Inventory\DatabaseRepository($config+['signed_directory'=>$directory]);
    $route = '/assets/assignments/'.$phone['assignmentId'].'/signed';
    $file = "%PDF-1.4\n";
    $offsets = [0];
    foreach ([
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
    ] as $index=>$object) {
        $offsets[] = strlen($file);
        $file .= ($index+1)." 0 obj\n".$object."\nendobj\n";
    }
    $xref = strlen($file);
    $file .= "xref\n0 4\n0000000000 65535 f \n";
    foreach (array_slice($offsets,1) as $offset) { $file .= sprintf("%010d 00000 n \n",$offset); }
    $file .= "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n".$xref."\n%%EOF\n";
    $receive = static fn(string $bytes, ?array $session, array $headers = []): array => callApi($storage,$route,[],$session,[
        'body'=>$bytes, 'headers'=>['content-type'=>'application/pdf']+$headers,
    ]);
    try {
        check($receive($file,null)['status']===401,'Sesión obligatoria.');
        check($receive($file,$reader)['status']===403,'Lector sin acceso al archivo.');
        check($receive($file,$admin,['x-csrf-token'=>'incorrecto'])['status']===403,'CSRF obligatorio.');
        check($receive('<?php echo "probe";',$admin)['status']===415,'Rechaza bytes que no son PDF.');
        check($receive(str_repeat('a',Inventory\SIGNED_PDF_LIMIT+1),$admin)['status']===413,'Limita el tamaño.');
        $saved = $data($receive($file,$admin),201);
        check($saved['equipmentId']===$phone['id'] && $saved['assignmentId']===$phone['assignmentId'],'Conserva custodia histórica.');
        check($data($receive($file,$admin),201)['id']===$saved['id'],'Reintento idempotente.');
        $paths = glob($directory.'/*.pdf');
        check(count($paths)===1,'Un solo archivo en el directorio privado.');
        $endpoint = '/assets/signed/'.$saved['id'].'/pdf';
        $pdf = callApi($storage,$endpoint,[],$admin,['method'=>'GET']);
        check($pdf['status']===200 && $pdf['body']->bytes===$file && str_starts_with($pdf['headers']['Content-Disposition'],'inline;'),
            'Visualización autenticada del PDF original.');
        check($api('GET',$endpoint,[],[],true)['status']===403,'El visor conserva permisos.');
        $listing = $data($api('GET','/assets/equipo/'.$phone['id'].'/signed'));
        check($listing['total']===1 && $listing['items'][0]['id']===$saved['id'] && $listing['current']===null,'Historial y asignación vigente separados.');
        check($api('GET','/assets/report')['status']===200,'El Excel acepta referencias a los PDF.');
        file_put_contents($paths[0],'alterado');
        check(callApi($storage,$endpoint,[],$admin,['method'=>'GET'])['status']===503,'Detecta archivos alterados.');
    } finally {
        foreach (glob($directory.'/*.pdf') as $filePath) { unlink($filePath); }
        rmdir($directory);
    }
});

scenario('MariaDB acta conjunta: agrupa equipos, cierra en una transacción y comparte un solo PDF', function () use ($api,$data,$repo,$admin,$returnInputs,$migration) {
    $catalogs=$repo->catalogs();
    $model=array_values(array_filter($catalogs->models,static fn($m)=>$m->type->value==='LAPTOP'&&$m->active))[0];
    $state=array_values(array_filter($repo->equipmentOptions()['states'],static fn($s)=>$s['code']==='OPERATIVO'))[0];
    $body=['type'=>'LAPTOP','code'=>null,'serial'=>null,'modelId'=>$model->id,'stateId'=>$state['id'],
        'hostname'=>null,'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'version'=>null,'parentId'=>null,
        'destination'=>['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
            'responsibleId'=>null,'responsibleName'=>'Persona del acta conjunta']];
    $firstSerial='ACTA-CONJUNTA-01';
    $previous=$body;
    $previous['serial']=$firstSerial;
    $previous['destination']['responsibleName']='Custodio anterior del acta';
    $data($api('POST','/equipment',$previous),201);
    $created=[];
    foreach ([$firstSerial,'ACTA-CONJUNTA-02','ACTA-CONJUNTA-03'] as $serial) {
        $created[]=$data($api('POST','/equipment',array_replace($body,['serial'=>$serial])),$serial===$firstSerial ? 200 : 201)['item']->jsonSerialize();
    }
    $person=$created[0]['responsibleId'];
    $route='/assets/responsibles/'.$person.'/returns';
    $people=$data($api('GET','/assets/responsibles',[],['q'=>'ACTA-CONJUNTA-01']));
    check($people['total']===1 && count($people['items'][0]['equipment'])===3,'Una coincidencia por serie muestra todo el equipo de la persona.');
    $assigned=$data($api('GET',$route))['items'];
    check(count($assigned)===3,'Consulta las tres asignaciones vigentes.');
    $checks=[];
    foreach (array_slice($created,0,2) as $unit) {
        $id=$unit['responsibles'][0]['assignmentId'];
        [, $check]=$returnInputs($id);
        $checks[]=$check+['assignmentId'=>$id,'completeness'=>'COMPLETO','handover'=>[
            'reset'=>'REALIZADO','credentialChange'=>'NO_APLICA','documents'=>'Acta de devolución','destination'=>'ALMACEN',
        ]];
    }
    $invalid=$checks; $invalid[1]['identifier']='SERIE-INCORRECTA';
    check($api('POST',$route,['items'=>$invalid])['status']===409,'Bloquea toda el acta si falla un checklist.');
    check($data($api('GET',$route))['items'][0]['draft']===null,'Revierte el borrador del primer equipo.');
    $drafts=$data($api('POST',$route,['items'=>$checks]));
    check(count($drafts)===2,'Selecciona dos de tres equipos.');
    $versions=array_map(static fn($item)=>['assignmentId'=>$item['assignmentId'],'version'=>$item['draft']['version']],$drafts);
    check($api('POST',$route.'/print',['items'=>[$versions[0]]])['status']===409,'Conserva los integrantes del acta al reabrir.');
    $data($api('POST',$route.'/print',['items'=>$versions]));
    $pdf="%PDF-1.4\n% Acta conjunta de prueba\n%%EOF\n";
    $close=static fn(string $bytes): array => callApi($repo,$route.'/complete',[],$admin,[
        'method'=>'POST','headers'=>['content-type'=>'multipart/form-data; boundary=fixture'],
        'returnFields'=>['items'=>json_encode($versions),'printed'=>'1','deliveredBy'=>'Persona del acta conjunta','receivedBy'=>'Recepción TI'],
        'readReturnPdf'=>static fn(): string=>$bytes,
    ]);
    check($close('archivo inválido')['status']===415,'Sin PDF válido no se cierra el acta.');
    $closed=$data($close($pdf));
    $movements=array_column(array_column($closed,'draft'),'movementId');
    check(count($movements)===2 && $movements[0]!==$movements[1],'Una devolución por equipo.');
    foreach ($movements as $movement) {
        $attachment=$api('GET','/assets/movements/'.$movement.'/attachment',[],['download'=>'1']);
        check($attachment['status']===200 && $attachment['body']->bytes===$pdf,'Los dos movimientos abren la misma acta.');
    }
    check((int)$migration->query('SELECT COUNT(*) FROM activos_movimientos_evidencias WHERE movimiento_id IN ('
        .implode(',',array_map('intval',$movements)).')')->fetchColumn()===1,'Solo se guarda una copia del PDF.');
    check(array_column(array_column($data($close($pdf)),'draft'),'movementId')===$movements,'Un reintento conserva los movimientos.');
    $available=$data($api('GET','/equipment',[],['available'=>'1','q'=>'ACTA-CONJUNTA']));
    check($available['total']===2 && $data($api('GET',$route))['items'][0]['equipmentId']===$created[2]['id'],
        'Los devueltos quedan disponibles y el excluido conserva su custodia.');
    $labelQuery = ['assignmentId'=>$checks[0]['assignmentId']];
    $label = $data($api('GET','/equipment/'.$created[0]['id'].'/delivery-label',[],$labelQuery));
    check($label['deliveredBy']==='Persona del acta conjunta' && $label['receivedBy']==='Recepción TI'
        && $label['equipment']->jsonSerialize()['serial']===$firstSerial && $label['area']===$catalogs->areas[0]->name,
        'La etiqueta usa la serie del activo y los participantes de su devolución.');
    check($api('GET','/equipment/'.$created[1]['id'].'/delivery-label',[],$labelQuery)['status']===404,
        'La devolución de un equipo no se puede usar para la etiqueta de otro.');
    $tracking=['mode'=>'reassignments','q'=>$firstSerial];
    check($data($api('GET','/tracking',[],$tracking+['includeAvailable'=>'0']))['total']===0
        && $data($api('GET','/tracking',[],$tracking+['includeAvailable'=>'1']))['total']===1,
        'Reasignaciones puede ocultar disponibles y conserva el histórico.');
});

scenario('MariaDB licencias: migración, vigencia, cupos concurrentes, renovación e integración con inventario', function () use ($api,$data,$migration) {
    $migration->exec('DELETE FROM auth_limites');
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/017_flujo_licencias.sql');
    for ($n=0; $n<2; $n++) {
        $statement = $migration->query($sql);
        while ($statement->nextRowset()) {}
        $statement->closeCursor();
    }
    $endpoint = '/assets/licenses';
    $legacy = $data($api('GET',$endpoint,[],['q'=>'LIC-PRUEBA-01'],true))['items'][0];
    check($legacy['manager'] === 'Responsable de prueba' && $legacy['status'] === 'PENDIENTE'
        && $legacy['seats'] === null && $legacy['reference'] === 'Contrato ficticio CT-01',
        'Importa la ficha sin inventar modalidad, cupos ni asignaciones.');
    check(count($data($api('GET',$endpoint.'/'.$legacy['id']))['periods']) === 1,'La migración es repetible.');
    $people = [];
    foreach (['Persona Alfa de prueba','Persona Beta de prueba'] as $name) {
        $migration->prepare('INSERT INTO responsables (codigo,nombre) VALUES (?,?)')->execute([$name,$name]);
        $people[] = $migration->lastInsertId();
    }
    $today = new DateTimeImmutable(Inventory\licenseToday());
    $date = static fn(string $when): string => $today->modify($when)->format('Y-m-d');
    $period = ['term'=>'TEMPORAL','start'=>$date('-10 days'),'end'=>$date('+20 days'),
        'seats'=>1,'provider'=>'Proveedor fixture','reference'=>'Orden de prueba PX-01'];
    $profile = ['code'=>'FLUJO-LIC-01','name'=>'Producto con cupos','edition'=>'Pro','mode'=>'PERSONA',
        'managerId'=>$people[0],'areaId'=>null,'coverage'=>null,'owner'=>'TI','classification'=>'INTERNA',
        'notes'=>null,'period'=>$period,'version'=>null];
    check($api('POST',$endpoint,$profile,[],true)['status']===403,'Lector sin permiso de escritura.');
    $license = $data($api('POST',$endpoint,$profile),201);
    $path = $endpoint.'/'.$license['id'];
    check($license['status']==='POR_VENCER' && $license['available']===1,'Deriva la vigencia y el saldo.');
    check($api('POST',$endpoint,$profile)['status']===409,'Código único del activo.');
    check($api('POST',$path.'/assign',['mode'=>'EQUIPO','targetId'=>$people[0],'reference'=>'Folio de prueba'])['status']===409,
        'El destino explícito evita asignaciones cruzadas si cambia la modalidad.');
    $workers = [];
    foreach ($people as $target) {
        $pipes = [];
        $process = proc_open([PHP_BINARY,__DIR__.'/license-assignment-worker.php',$license['id'],$target],
            [0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
        check(is_resource($process),'Inicia el proceso concurrente.');
        fclose($pipes[0]);
        $workers[] = [$process,$pipes];
    }
    $statuses = [];
    foreach ($workers as [$process,$pipes]) {
        $statuses[] = (int)stream_get_contents($pipes[1]);
        $error = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        check(proc_close($process)===0,'Proceso concurrente: '.$error);
    }
    sort($statuses);
    check($statuses===[201,409],'Solo un proceso obtiene el último cupo.');
    $active = $data($api('GET',$path.'/assignments'))['items'][0];
    $group = $data($api('GET','/assets/responsibles',[],['q'=>'Producto con cupos']));
    check($group['total']===1 && $group['items'][0]['id']===$active['targetId']
        && $group['items'][0]['equipment']===[] && $group['items'][0]['licenses'][0]['id']===$license['id'],
        'La persona aparece en Registro aunque solo tenga licencia.');
    $latest = $data($api('GET',$path));
    $close = ['version'=>$latest['version'],'reference'=>'Confirmación de prueba','reason'=>'Final de contrato'];
    check($latest['available']===0 && $api('POST',$path.'/close',$close)['status']===409,'Cierre bloqueado mientras haya asignaciones.');
    check($api('PATCH',$path,array_replace($profile,['version'=>$license['version']]))['status']===409,'Edición con versión obsoleta.');
    $renews = array_replace($period,['start'=>$date('+21 days'),'end'=>$date('+1 year'),'seats'=>3,'reference'=>'Renovación de prueba PX-02']);
    check($api('POST',$path.'/renew',['version'=>$latest['version'],'period'=>array_replace($renews,['start'=>$date('+20 days')])])['status']===400,
        'Impide solapamiento contractual.');
    $data($api('POST',$path.'/renew',['version'=>$latest['version'],'period'=>$renews]));
    $renewed = $data($api('GET',$path));
    check(count($renewed['periods'])===2 && $renewed['periods'][1]['reference']===$period['reference']
        && $renewed['seats']===1 && $renewed['scheduledSeats']===3,'Conserva ambos periodos y el cupo actual.');
    $released = $path.'/assignments/'.$active['id'].'/release';
    $release = ['reference'=>'Retiro de prueba PX-03'];
    check($data($api('POST',$released,$release))['available']===1 && $data($api('POST',$released,$release))['available']===1,
        'Libera una vez, conserva la evidencia y acepta el mismo reintento.');
    check($data($api('GET',$path.'/assignments',[],['state'=>'released']))['total']===1
        && $data($api('GET','/assets/responsibles',[],['q'=>'Producto con cupos']))['total']===0,
        'Retira la asignación vigente y conserva la liberada.');
    $latest = $data($api('GET',$path));
    $closed = $data($api('POST',$path.'/close',array_replace($close,['version'=>$latest['version']])));
    check($closed['status']==='CERRADA' && $closed['available']===0,'Cierre conserva historial y deja de asignar cupos.');
    $trace = $data($api('GET','/assets/trace',[],['catalogId'=>$license['id']]));
    $types = array_column($trace['items'],'type');
    foreach (['ALTA','LICENCIA_ASIGNADA','LICENCIA_LIBERADA','LICENCIA_RENOVADA','LICENCIA_CERRADA'] as $type) {
        check(in_array($type,$types,true),'Histórico común incluye '.$type);
    }

    $equipment = $data($api('GET',$endpoint.'/targets',[],['mode'=>'EQUIPO','q'=>'ACTA-CONJUNTA-01']))[0];
    $device = $data($api('POST',$endpoint,array_replace($profile,[
        'code'=>'FLUJO-LIC-02','name'=>'Producto por equipo','mode'=>'EQUIPO',
    ])),201);
    $devicePath = $endpoint.'/'.$device['id'];
    $data($api('POST',$devicePath.'/assign',['mode'=>'EQUIPO','targetId'=>$equipment['id'],'reference'=>'Instalación de prueba']),201);
    check($data($api('GET',$endpoint,[],['equipmentId'=>$equipment['id']]))['items'][0]['id']===$device['id'],
        'La ficha del equipo consulta la misma licencia.');
    check($data($api('GET','/assets/trace',[],['equipmentId'=>$equipment['id'],'serial'=>'ACTA-CONJUNTA-01',
        'type'=>'LICENCIA_ASIGNADA']))['total']===1,'La trazabilidad relaciona la asignación con el equipo y su serie.');
    $site = $data($api('POST',$endpoint,array_replace($profile,[
        'code'=>'FLUJO-LIC-03','name'=>'Producto por sitio','mode'=>'SITIO','coverage'=>'Planta ficticia',
        'period'=>array_replace($period,['term'=>'PERPETUA','end'=>null,'seats'=>null]),
    ])),201);
    check($site['status']==='VIGENTE' && $site['available']===null,'Vigencia perpetua por sitio sin cupos.');
    $expired = $data($api('POST',$endpoint,array_replace($profile,[
        'code'=>'FLUJO-LIC-04','name'=>'Producto vencido','period'=>array_replace($period,['end'=>$date('-1 day')]),
    ])),201);
    check($expired['status']==='VENCIDA' && $api('POST',$endpoint.'/'.$expired['id'].'/assign',
        ['mode'=>'PERSONA','targetId'=>$people[0],'reference'=>'Folio'])['status']===409,'Una licencia vencida no acepta nuevas asignaciones.');
    $pending = $data($api('GET','/assets/pending',[],['period'=>'all']));
    check($data($api('GET',$endpoint,[],['status'=>'review','period'=>'all']))['total']===$pending['licenseReview'],
        'El contador y el listado consultan la misma vigencia.');
    $report = $api('GET','/assets/report',[],['type'=>'licencias']);
    check($report['status']===200 && $report['body'] instanceof Inventory\DocumentDownload,'Descarga el Excel de licencias.');
    $excel = $report['body'];
    $file = tempnam(sys_get_temp_dir(),'report-license-test');
    try {
        file_put_contents($file,$excel->bytes);
        $zip = new ZipArchive();
        check($zip->open($file)===true,'Abre el Excel.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet2.xml'),'Retiro de prueba PX-03')
            && str_contains($zip->getFromName('xl/worksheets/sheet3.xml'),'Renovación de prueba PX-02'),
            'El Excel incluye asignaciones y vigencias históricas.');
        $zip->close();
    } finally {
        unlink($file);
    }
});

scenario('MariaDB resguardos vinculados, nómina y área original',function() use ($api,$data,$migration,$repo,$admin,$reader,$config) {
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/018_identidad_resguardos.sql');
    for ($attempt=0;$attempt<2;$attempt++) {
        $batch = $migration->query($sql);
        while ($batch->nextRowset()) {}
        $batch->closeCursor();
    }
    $migration->exec('DELETE FROM auth_limites');
    $options=$repo->equipmentOptions();
    $catalogs=$options['catalogs'];
    $model=array_values(array_filter($catalogs->models,static fn($model): bool=>$model->type->value==='LAPTOP' && $model->active))[0];
    $state=array_values(array_filter($options['states'],static fn(array $state): bool=>$state['code']==='OPERATIVO'))[0];
    $patch=['type'=>'LAPTOP','code'=>null,'serial'=>'RESGUARDO-VINCULADO-PRUEBA','modelId'=>$model->id,
        'stateId'=>$state['id'],'hostname'=>null,'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,
        'destination'=>['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
            'responsibleId'=>null,'responsibleName'=>null,'responsibles'=>[
                ['responsibleId'=>null,'responsibleName'=>'Firmante del resguardo Alfa','payroll'=>'00030299'],
                ['responsibleId'=>null,'responsibleName'=>'Firmante del resguardo Beta'],
            ]],
        'parentId'=>null,'version'=>null];
    check($api('POST','/equipment',$patch)['status']===400,'Cada nueva persona debe tener nómina antes de asignar el equipo.');
    check((int)$migration->query("SELECT COUNT(*) FROM equipos WHERE numero_serie='RESGUARDO-VINCULADO-PRUEBA'")->fetchColumn()===0,
        'Se revierte la asignación compartida incompleta.');
    $patch['destination']['responsibles'][1]['payroll']='00030298';
    $saved=$data($api('POST','/equipment',$patch),201)['item']->jsonSerialize();
    $equipment=new Inventory\EntityId($saved['id']);
    check($saved['responsibles'][0]['payroll']==='00030299','La nómina conserva ceros.');
    $alpha=$saved['responsibles'][0]['id'];
    $payrollSearch=['q'=>'00030299'];
    $equipmentSearch = $data($api('GET','/equipment',[],$payrollSearch))['items'];
    check(in_array($saved['id'],array_map(static fn($row)=>$row->id(),$equipmentSearch),true),'Equipos encuentra la nómina.');
    $registry=$data($api('GET','/assets',[],$payrollSearch+['scope'=>'equipment']));
    check($registry['total']===1,'Registro de activos encuentra la nómina asociada.');
    $people=$data($api('GET','/assets/responsibles',[],$payrollSearch));
    check($people['total']===1 && $people['items'][0]['id']===$alpha,'El registro de responsables muestra a la persona por nómina.');
    foreach ([['q'=>'00030299'],['user'=>'00030299'],['users'=>'["nomina:00030299"]']] as $filter) {
        $trace=$data($api('GET','/assets/trace',[],$filter+['equipmentId'=>$saved['id'],'period'=>'all']));
        check($trace['total']>0,'La trazabilidad admite la nómina en cada filtro de personas.');
    }
    $traceOptions=$data($api('GET','/assets/trace/options'));
    check(in_array('00030299',array_column($traceOptions['users']['payrolls'],'payroll'),true),'Nómina disponible para selección múltiple.');
    $tracePeople=$data($api('GET','/assets/trace/options',[],$payrollSearch+['group'=>'users']));
    check(array_column($tracePeople['payrolls'],'payroll')===['00030299'],'El selector de usuarios encuentra la nómina con sus ceros.');
    $equipmentPeople=$data($api('GET','/equipment/responsibles',[],$payrollSearch));
    check(array_column($equipmentPeople,'id')===[$alpha],'El buscador del formulario encuentra al responsable por nómina.');
    $traceSerials=$data($api('GET','/assets/trace/options',[],['group'=>'serials','q'=>$saved['serial']]));
    check($traceSerials['items']===[$saved['serial']] && !$traceSerials['truncated'],'El selector busca el serial en todo el registro.');
    $traceAreas=$data($api('GET','/assets/trace/options',[],['group'=>'areas','q'=>$saved['area']]));
    check(in_array($saved['area'],$traceAreas['items'],true),'El selector de áreas encuentra su valor por nombre.');
    $targets='/assets/licenses/targets';
    check(array_column($data($api('GET',$targets,[],$payrollSearch+['mode'=>'PERSONA'])),'id')===[$alpha],
        'Licencias encuentra a la persona por nómina.');
    check(in_array($saved['id'],array_column($data($api('GET',$targets,[],$payrollSearch+['mode'=>'EQUIPO'])),'id'),true),
        'Licencias encuentra el equipo por nómina de su responsable.');
    check($data($api('GET','/history',[],$payrollSearch+['equipmentId'=>$saved['id']]))['total']>0,'El histórico encuentra la nómina.');
    $historyPdo = new PDO('mysql:host='.$config['host'].';port='.$config['port'].';dbname='.$config['database'],
        $config['user'],$config['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $historyPdo->prepare("INSERT INTO auditoria_eventos (equipo_id,accion,entidad,entidad_id,ocurrido_en) VALUES (?,?,?,?,?)")
        ->execute([$saved['id'],'EVENTO_ANTERIOR_PRUEBA','equipos',$saved['id'],'2000-01-01 00:00:00']);
    $historyPdo->prepare("INSERT INTO auditoria_eventos (equipo_id,accion,entidad,entidad_id) VALUES (?,?,?,?)")
        ->execute([$saved['id'],'EVENTO_VIGENTE_PRUEBA','equipos',$saved['id']]);
    $byPerson=array_column($data($api('GET','/history',[],$payrollSearch+['equipmentId'=>$saved['id']]))['items'],'action');
    check(in_array('EVENTO_VIGENTE_PRUEBA',$byPerson,true) && !in_array('EVENTO_ANTERIOR_PRUEBA',$byPerson,true),
        'Buscar a una persona en el histórico no trae eventos del equipo de antes de su custodia.');
    $historyPage=$data($api('GET','/history',[],['entity'=>'equipos']));
    $historyAll=$data($api('GET','/history',[],['entity'=>'equipos','export'=>'1']));
    check(count($historyAll['items'])===$historyPage['total'] && $historyPage['total']>count($historyPage['items']),
        'El histórico exporta todos los eventos filtrados, no solo la página.');
    check($api('GET','/history',[],['export'=>'2'])['status']===400,'El histórico rechaza un formato de exportación inválido.');
    $traceAll=$data($api('GET','/assets/trace',[],['period'=>'all','export'=>'1']));
    $tracePage=$data($api('GET','/assets/trace',[],['period'=>'all']));
    check(count($traceAll['items'])===$tracePage['total'],'La trazabilidad exporta todos los movimientos filtrados.');
    $duplicate=$patch;
    $duplicate['version']=$saved['version'];
    $duplicate['destination']['responsibles'][1]['payroll']='00030299';
    check($api('PATCH','/equipment/'.$equipment->value,$duplicate)['status']===409,'La nómina no se reutiliza para otra persona.');
    $origin=$migration->query("SELECT CONCAT(r.area_origen_id,':',ar.nombre) FROM responsables r JOIN areas ar ON ar.id=r.area_origen_id
        WHERE numero_nomina='00030299'")->fetchColumn();
    check(is_string($origin),'Guarda área original.');
    $context=$data($api('GET','/assets/assignments/'.$saved['responsibles'][0]['assignmentId'].'/return'));
    check($context['deliveredArea']===explode(':',$origin,2)[1],'El área sale de la asignación original de la persona.');
    $beta=$saved['responsibles'][1];
    $migration->prepare('UPDATE responsables SET numero_nomina=NULL WHERE id=?')->execute([$beta['id']]);
    $edit=$patch;
    $edit['version']=$saved['version'];
    $edit['notes']='Edición de un equipo con asignación anterior';
    $edit['destination']['responsibles']=[
        ['responsibleId'=>$alpha,'responsibleName'=>null],
        ['responsibleId'=>$beta['id'],'responsibleName'=>null],
    ];
    $saved=$data($api('PATCH','/equipment/'.$equipment->value,$edit))['item']->jsonSerialize();
    check($saved['responsibles'][1]['assignmentId']===$beta['assignmentId'],'Editar un equipo anterior conserva su asignación.');
    $edit['version']=$saved['version'];
    $edit['destination']['responsibles'][1]['payroll']='00030298';
    $saved=$data($api('PATCH','/equipment/'.$equipment->value,$edit))['item']->jsonSerialize();
    check($saved['responsibles'][1]['payroll']==='00030298','Permite completar la nómina anterior desde el equipo.');

    $fixture=custodyFixture('computo');
    $actor=new Inventory\UserId($admin['body']['user']['id']);
    try {
        $copy=$repo->generateCustody($actor,$equipment,[
            'date'=>'2026-11-30','amount'=>'100.00','model'=>'Resguardo compartido de prueba','priceId'=>null,
            'savePrice'=>false,'priceLabel'=>null,'version'=>$saved['version'],'shared'=>true,
        ],$fixture['template'],'custody-document-test');
    } finally { removeCustodyFixture($fixture); }
    $documents='/assets/equipo/'.$equipment->value.'/documents';
    $items=$data($api('GET',$documents))['items'];
    $entry=array_values(array_filter($items,fn(array $item): bool=>$item['kind']==='resguardo' && $item['id']===$copy->documentId))[0];
    check($entry['linked'] && $entry['signedId']===null,'El documento generado aparece pendiente en la ficha.');
    $byPayroll=$data($api('GET',$documents,[],$payrollSearch))['items'];
    check(count($byPayroll)===1 && $byPayroll[0]['id']===$copy->documentId,'Resguardos busca por la nómina de cada firmante.');
    check($api('GET',$documents,[],[],true)['status']===403,'La biblioteca requiere permiso de edición.');
    $submit=static fn(string $path,string $bytes,array $session): array=>callApi($repo,$path,[],$session,
        ['method'=>'POST','body'=>$bytes,'headers'=>['content-type'=>'application/pdf']]);
    $original="%PDF-1.4\n% Acta original de prueba\n%%EOF\n";
    $signed="%PDF-1.4\n% Acta firmada de prueba\n%%EOF\n";
    check($submit('/custody/'.$copy->documentId.'/pdf',$original,$admin)['status']===204,'Archiva original.');
    $upload='/assets/custody/'.$copy->documentId.'/signed';
    check($submit($upload,$original,$admin)['status']===409,'El original no se acepta como firmado.');
    check($submit($upload,$signed,$reader)['status']===403,'El lector no escribe un PDF.');
    $file=$data($submit($upload,$signed,$admin),201);
    check($data($submit($upload,$signed,$admin),201)['id']===$file['id'],'Reintento conserva un único PDF.');
    $list=$data($api('GET','/assets/documents',[],['q'=>'Resguardo compartido de prueba']));
    check($list['total']===1 && $list['items'][0]['signedId']===$file['id'] && $list['items'][0]['originalPdf'],
        'La biblioteca muestra original y firmado juntos.');
    $pdf=$api('GET','/assets/signed/'.$file['id'].'/pdf');
    check($pdf['status']===200 && $pdf['body']->bytes===$signed,'La copia firmada se recupera de la base.');
    $linked=$migration->prepare('SELECT COUNT(*) FROM resguardo_asignaciones WHERE resguardo_id=?');
    $linked->execute([$copy->documentId]);
    check((int)$linked->fetchColumn()===2,'Se conserva la relación con ambos firmantes.');
    $all=$data($api('GET','/assets/documents'))['items'];
    check(count(array_filter($all,static fn(array $item): bool=>$item['kind']==='devolucion'))>0,'El acta de devolución firmada está en la biblioteca.');
    check($api('POST','/equipment/'.$equipment->value.'/label',['kind'=>'inventory','responsibleId'=>null,
        'line'=>null,'serial'=>null])['status']===204,'Registra la etiqueta en la auditoría del equipo.');
});

scenario('MariaDB compras y directorio: fecha e identidad fijas, altas disponibles y reportes', function () use ($config,$admin,$reader,$data,$migration,$profile) {
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/019_compras_instalaciones.sql');
    for ($i=0; $i<2; $i++) {
        $result = $migration->query($sql);
        while ($result->nextRowset()) {}
        $result->closeCursor();
    }
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method, string $path, array $body = [], array $query = [], bool $readOnly = false): array =>
        callApi($repo,$path,$body,$readOnly ? $reader : $admin,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.106']);
    $options = $repo->equipmentOptions();
    check($options['purchaseIntake'] === true,'La migración habilita las altas de compra.');
    $catalogs = $options['catalogs'];
    $models = array_values(array_filter($catalogs->models,static fn($m) => $m->type->value==='LAPTOP' && $m->active));
    $phones = array_values(array_filter($catalogs->models,static fn($m) => $m->type->value==='TELEFONO' && $m->active));
    $states = array_column($options['states'],'id','code');
    $stock = ['type'=>'LAPTOP','code'=>null,'serial'=>'COMPRA-PRUEBA-01','modelId'=>$models[0]->id,'stateId'=>$states['ALMACEN'],
        'hostname'=>null,'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'version'=>null,'parentId'=>null,'destination'=>null];
    $assignment = ['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
        'responsibleId'=>null,'responsibleName'=>null,'responsibles'=>[
            ['responsibleId'=>null,'responsibleName'=>'Titular de compra Alfa','payroll'=>'00030294'],
            ['responsibleId'=>null,'responsibleName'=>'Titular de compra Beta','payroll'=>'00030295'],
        ]];
    $endpoint = '/equipment';
    check($api('POST',$endpoint,$stock)['status']===400,'Una compra requiere fecha.');
    $future = (new DateTimeImmutable(Inventory\licenseToday()))->modify('+1 day')->format('Y-m-d');
    check($api('POST',$endpoint,$stock+['purchaseDate'=>$future])['status']===400,'Rechaza fecha de compra futura.');
    $intake = $stock+['purchaseDate'=>'2021-06-18'];
    check($api('POST',$endpoint,array_replace($intake,['destination'=>$assignment]))['status']===400,'El alta es separada de la entrega.');
    $purchased = $data($api('POST',$endpoint,$intake),201)['item']->jsonSerialize();
    check($purchased['purchaseDate']==='2021-06-18' && $purchased['stateCode']==='ALMACEN' && $purchased['responsibles']===[],
        'Alta en Almacén con fecha de compra, sin custodia.');
    check($api('POST',$endpoint,$intake)['status']===409,'Una compra duplicada no altera el equipo.');
    $available = $data($api('GET',$endpoint,[],['available'=>'1','q'=>$stock['serial']],true));
    check($available['total']===1,'El equipo nuevo se puede seleccionar entre los disponibles.');
    $device = $endpoint.'/'.$purchased['id'];
    $edit = array_replace($stock,['version'=>$purchased['version']]);
    check($api('PATCH',$device,$edit+['purchaseDate'=>'2021-06-19'])['status']===409,'Bloquea cambios a la fecha de compra.');
    check($api('PATCH',$device,array_replace($edit,['serial'=>'COMPRA-SERIE-FALSA']))['status']===409,'Bloquea cambios al serial comprado.');
    $assetPath = '/assets/equipo/'.$purchased['id'];
    $asset = $data($api('GET',$assetPath))['asset'];
    check($asset['purchaseLocked'] && $asset['purchaseDate']==='2021-06-18','La ficha de auditoría muestra la fecha fija.');
    check($api('PATCH',$assetPath,array_replace($profile,['category'=>'HARDWARE','purchaseDate'=>'2021-06-19',
        'version'=>$asset['version']]))['status']===409,'El perfil de activos tampoco cambia la fecha fija.');
    $assigned = $data($api('PATCH',$device,array_replace($edit,['stateId'=>$states['OPERATIVO'],'destination'=>$assignment])))['item']->jsonSerialize();
    check(count($assigned['responsibles'])===2,'La compra se puede asignar a dos personas después del alta.');
    $purchases = $data($api('GET','/equipment/reports/purchases',[],
        ['type'=>'LAPTOP','from'=>'2021-06-01','to'=>'2021-06-30','q'=>'00030294','export'=>'1'],true));
    check($purchases['total']===1 && $purchases['items'][0]['id']===$purchased['id']
        && $purchases['items'][0]['purchaseDate']==='2021-06-18','El reporte filtra el equipo comprado por nómina y fecha.');
    check($data($api('GET','/equipment/reports/purchases',[],['from'=>'2021-06-19','q'=>'00030294']))['total']===0,
        'El filtro excluye compras fuera del periodo.');
    $phone = array_replace($stock,['type'=>'TELEFONO','modelId'=>$phones[0]->id,'serial'=>'COMPRA-TELEFONO-01',
        'imeis'=>[['value'=>'123400000009876','slot'=>1]]]);
    $cell = $data($api('POST',$endpoint,$phone+['purchaseDate'=>'2021-06-21']),201)['item']->jsonSerialize();
    $data($api('PATCH',$endpoint.'/'.$cell['id'],array_replace($phone,['version'=>$cell['version'],'stateId'=>$states['OPERATIVO'],
        'line'=>'4429918844','destination'=>$assignment])));
    $directory = $data($api('GET','/equipment/reports/phones',[],['q'=>'4429918844'],true));
    check($directory['total']===2 && array_column($directory['items'],'payroll')===['00030294','00030295']
        && $directory['items'][0]['phone']==='+524429918844','Un teléfono compartido aparece para ambas personas con línea vigente.');
    check($data($api('GET','/equipment/reports/payroll',[],['q'=>'COMPRA-TELEFONO-01']))['total']===0,
        'El reporte de nómina no incluye a quien ya tiene nómina.');
    $migration->prepare('UPDATE responsables SET numero_nomina=NULL WHERE numero_nomina=?')->execute(['00030295']);
    try {
        $missing = $data($api('GET','/equipment/reports/payroll',[],['q'=>'COMPRA-TELEFONO-01'],true));
        check($missing['total']===1 && $missing['items'][0]['id']===$cell['id'] && $missing['items'][0]['payroll']===null,
            'El reporte lista a la persona con equipo vigente y sin nómina.');
    } finally {
        $migration->prepare('UPDATE responsables SET numero_nomina=? WHERE numero_nomina IS NULL AND nombre=?')
            ->execute(['00030295',$directory['items'][1]['person']]);
    }
    $attention = $data($api('GET','/dashboard',[],[],true))['attention'];
    check(array_keys($attention)===['unsignedCustodies','unsignedOverWeek','licensesDue','licensesExpired','withoutPayroll','agingEquipment','openDepartures']
        && $attention['withoutPayroll']>=1 && $attention['agingEquipment']>=1 && $attention['unsignedCustodies']>=1
        && $attention['licensesDue']>=1 && $attention['licensesExpired']>=1,
        'El tablero cuenta resguardos sin firmar, licencias por vencer y vencidas, responsables sin nómina y equipos antiguos. '.json_encode($attention));
});

scenario('MariaDB licencias nominativas: tres instalaciones, un cupo y renovación', function () use ($config,$admin,$data) {
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method, string $path, array $body = [], array $query = []): array =>
        callApi($repo,$path,$body,$admin,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.106']);
    $endpoint = '/assets/licenses';
    $people = array_column($data($api('GET',$endpoint.'/targets',[],['mode'=>'PERSONA','q'=>'Titular de compra'])),'id');
    $devices = array_column($data($api('GET',$endpoint.'/targets',[],['mode'=>'EQUIPO','q'=>'ACTA-CONJUNTA'])),'id');
    check(count($people)===2 && count($devices)===3,'Titulares y equipos de prueba disponibles.');
    $date = new DateTimeImmutable(Inventory\licenseToday());
    $period = ['term'=>'TEMPORAL','start'=>$date->modify('-10 days')->format('Y-m-d'),'end'=>$date->modify('+20 days')->format('Y-m-d'),
        'seats'=>2,'provider'=>'Proveedor ficticio','reference'=>'Compra de prueba 019'];
    $license = $data($api('POST',$endpoint,['code'=>'CUENTA-PRUEBA-019','name'=>'Licencia por cuenta de prueba','edition'=>null,
        'mode'=>'PERSONA','managerId'=>$people[0],'areaId'=>null,'coverage'=>null,'owner'=>'IT','classification'=>'INTERNA',
        'notes'=>null,'period'=>$period,'version'=>null]),201);
    $path = $endpoint.'/'.$license['id'];
    $assign = ['mode'=>'PERSONA','targetId'=>$people[0],'reference'=>'Folio nominativo'];
    check($license['supportsInstallations'] && $api('POST',$path.'/assign',$assign)['status']===400,'Se pide una cuenta para un titular nuevo.');
    $installation = ['account'=>'alfa@example.test','equipmentIds'=>$devices];
    check($api('POST',$path.'/assign',$assign+array_replace($installation,['equipmentIds'=>[...$devices,'999899']]))['status']===400,
        'La API limita la cuenta a tres equipos.');
    $assigned = $data($api('POST',$path.'/assign',$assign+$installation),201);
    check($assigned['assigned']===1 && $assigned['available']===1 && $assigned['holders']===['Titular de compra Alfa'],
        'Tres instalaciones de un titular ocupan un cupo.');
    check($api('POST',$path.'/assign',array_replace($assign,['targetId'=>$people[1]])+$installation)['status']===409,
        'La misma cuenta no se asigna a otra persona.');
    $assignment = $data($api('GET',$path.'/assignments'))['items'][0];
    check($assignment['account']===$installation['account'] && array_column($assignment['installations'],'id')===$devices,
        'La ficha devuelve la cuenta y sus tres equipos en orden.');
    check($data($api('GET',$endpoint,[],['q'=>$installation['account']]))['items'][0]['id']===$license['id'],
        'Busca licencias por cuenta.');
    $linked = static fn(string $id): array => array_column($data($api('GET',$endpoint,[],['equipmentId'=>$id]))['items'],'id');
    check(in_array($license['id'],$linked($devices[2]),true),'El equipo muestra su licencia instalada.');
    $changes = ['account'=>'cuenta-auditada@example.test','equipmentIds'=>array_slice($devices,0,2),'version'=>$assigned['version']];
    $changePath = $path.'/assignments/'.$assignment['id'].'/installations';
    $updated = $data($api('PATCH',$changePath,$changes));
    check($updated['assigned']===1 && !in_array($license['id'],$linked($devices[2]),true),'Editar instalaciones no altera el cupo y retira el vínculo.');
    check($api('PATCH',$changePath,$changes)['status']===409,'Rechaza una actualización con la versión anterior.');
    $next = array_replace($period,['start'=>$date->modify('+21 days')->format('Y-m-d'),'end'=>$date->modify('+1 year')->format('Y-m-d')]);
    $renewed = $data($api('POST',$path.'/renew',['version'=>$updated['version'],'period'=>$next]));
    check($renewed['end']===$period['end'] && $renewed['scheduledRenewal']===$next['start'],'Distingue la fecha de vencimiento de la renovación registrada.');
    $events = $data($api('GET','/assets/trace',[],['catalogId'=>$license['id'],'type'=>'LICENCIA_INSTALACIONES_ACTUALIZADAS']));
    check($events['total']===1,'Los cambios de cuenta e instalaciones quedan en el histórico.');
});

scenario('MariaDB confirmación por enlace: PDF privado, custodia exacta, caducidad y aceptación individual', function () use ($config,$admin,$reader,$data,$migration) {
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/020_confirmaciones_resguardo.sql');
    $migration->exec($sql);
    $migration->exec($sql);
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method, string $path, array $body = [], array $query = [], ?array $session = null): array =>
        callApi($repo,$path,$body,$session ?? $admin,['method'=>$method,'query'=>$query]);
    $item = $data($api('GET','/equipment',[],['q'=>'COMPRA-PRUEBA-01']))['items'][0]->jsonSerialize();
    $unit = new Inventory\EntityId($item['id']);
    $fixture = custodyFixture('computo');
    try {
        $copy = $repo->generateCustody(new Inventory\UserId($admin['body']['user']['id']),$unit,[
            'date'=>'2026-11-30','amount'=>'100.00','model'=>'Prueba de confirmación por enlace','priceId'=>null,
            'savePrice'=>false,'priceLabel'=>null,'version'=>$item['version'],'shared'=>true,
        ],$fixture['template'],'confirmation-document-test');
    } finally { removeCustodyFixture($fixture); }
    $doc = $copy->documentId;
    $links = '/assets/custody/'.$doc.'/confirmations';
    $file = '/custody/'.$doc.'/pdf';
    $original = "%PDF-1.4\n% Resguardo original de enlace\n%%EOF\n";
    $signers = array_column($item['responsibles'],null,'payroll');
    $first = ['assignmentId'=>$signers['00030294']['assignmentId']];
    $second = ['assignmentId'=>$signers['00030295']['assignmentId']];
    check($api('POST',$links,$first)['status']===409,'Exige un PDF archivado antes de compartir.');
    check(callApi($repo,$file,[],$admin,['method'=>'POST','body'=>$original,'headers'=>['content-type'=>'application/pdf']])['status']===204,
        'Archiva el documento que se va a revisar.');
    check(callApi($repo,$file,[],null,['method'=>'GET'])['status']===401,'La ruta original sigue siendo privada.');
    check($api('GET',$links,[],[],$reader)['status']===403 && $api('POST',$links,$first,[],$reader)['status']===403,
        'Permite gestionar enlaces solo a editores.');
    check($api('POST',$links,['assignmentId'=>'999999'])['status']===404,'No genera enlace de una asignación ajena.');
    $public = static fn(string $action, array $body, array $override = []): array =>
        callApi($repo,'/confirmaciones/'.$action,$body,null,$override+['method'=>'POST','ip'=>'127.0.0.199']);
    $previous = $data($api('POST',$links,$first),201);
    $link = $data($api('POST',$links,$first),201);
    check($link['requiresPayroll'] && $link['token']!==$previous['token'],'El enlace nuevo reemplaza el anterior.');
    $credentials = ['token'=>$link['token'],'payroll'=>'00030294'];
    check($public('revisar',array_replace($credentials,['token'=>$previous['token']]))['status']===404,'Un enlace reemplazado es inválido.');
    check($public('documento',array_replace($credentials,['payroll'=>'00030295']))['status']===403,'La otra persona no abre el PDF con su nómina.');
    check($public('revisar',$credentials,['headers'=>['origin'=>'https://fuera.example']])['status']===403,'Exige el origen de la aplicación.');
    $preview = $data($public('revisar',$credentials));
    check($preview['name']===$signers['00030294']['name'] && $preview['hash']===hash('sha256',$original),'Entrega los datos de la persona y el hash exacto.');
    $pdf = $public('documento',$credentials);
    check($pdf['status']===200 && $pdf['body']->bytes===$original,'La revisión descarga solo el PDF vinculado.');
    check($public('aceptar',$credentials+['hash'=>str_repeat('1',64),'accepted'=>true])['status']===409,'Impide aceptar otro contenido.');
    check($public('aceptar',$credentials+['hash'=>$preview['hash'],'accepted'=>false])['status']===400,'Requiere una confirmación explícita.');
    $acceptance = $credentials+['hash'=>$preview['hash'],'accepted'=>true];
    check($data($public('aceptar',$acceptance))['confirmed'],'Confirma sin una cuenta de operador.');
    check($data($public('aceptar',$acceptance))['confirmed'],'El reintento conserva la recepción.');
    check($public('documento',$credentials)['status']===409 && $api('POST',$links,$first)['status']===409,
        'El enlace usado no vuelve a abrir el PDF ni se reemplaza.');
    check(!$data($api('GET',$links))['complete'],'Una persona pendiente mantiene abierto el resguardo compartido.');
    $revoked = $data($api('POST',$links,$second),201);
    $data($api('POST',$links.'/revoke',$second));
    check($public('revisar',['token'=>$revoked['token'],'payroll'=>'00030295'])['status']===404,'Revocar impide abrir un enlace compartido.');
    $expired = $data($api('POST',$links,$second),201);
    $migration->prepare('UPDATE resguardo_confirmaciones SET vence_en=UTC_TIMESTAMP(6)-INTERVAL 1 MINUTE
        WHERE resguardo_id=? AND asignacion_id=?')->execute([$doc,$second['assignmentId']]);
    check($public('revisar',['token'=>$expired['token'],'payroll'=>'00030295'])['status']===404,'Un enlace vencido deja de funcionar.');
    $migration->prepare('UPDATE responsables SET numero_nomina=NULL WHERE id=?')->execute([$signers['00030295']['id']]);
    try {
        $legacy = $data($api('POST',$links,$second),201);
        check(!$legacy['requiresPayroll'],'Un responsable anterior sin nómina usa el enlace personal.');
        check($data($public('aceptar',['token'=>$legacy['token'],'payroll'=>null,'hash'=>$preview['hash'],'accepted'=>true]))['confirmed'],
            'Guarda la recepción del responsable anterior.');
    } finally {
        $migration->prepare('UPDATE responsables SET numero_nomina=? WHERE id=?')->execute(['00030295',$signers['00030295']['id']]);
    }
    $confirmed = $data($api('GET',$links));
    check($confirmed['complete'] && array_column($confirmed['people'],'verification')===['ENLACE_NOMINA','ENLACE'],
        'La constancia distingue cómo confirmó cada persona.');
    check(callApi($repo,'/assets/custody/'.$doc.'/signed',[],$admin,['method'=>'POST',
        'body'=>"%PDF-1.4\n% Firmado a mano despues del enlace\n%%EOF\n",'headers'=>['content-type'=>'application/pdf']])['status']===409,
        'Un resguardo firmado por todos por enlace no acepta otro PDF firmado.');
    $library = $data($api('GET','/assets/documents',[],['q'=>'Prueba de confirmación por enlace']));
    check($library['linkConfirmations'] && $library['items'][0]['confirmed']===2 && $library['items'][0]['signedId']===null,
        'La biblioteca muestra ambos responsables confirmados junto al original.');
    $pending = $data($api('GET','/assets',[],['q'=>$item['serial'],'pending'=>'receipt','period'=>'all']));
    check($pending['total']===0,'Los responsables confirmados salen de pendientes de resguardo.');
    $trace = $data($api('GET','/assets/trace',[],['equipmentId'=>$unit->value,'type'=>'CONFIRMACION_RESGUARDO']));
    check($trace['total']===2,'El histórico distingue una sola confirmación por persona.');
    $hash = $migration->prepare('SELECT HEX(token_sha256) FROM resguardo_confirmaciones WHERE resguardo_id=? AND asignacion_id=?');
    $hash->execute([$doc,$first['assignmentId']]);
    check(strtolower($hash->fetchColumn())===hash('sha256',$link['token']),'El enlace se almacena solo como hash.');
});

scenario('MariaDB resguardos por correo: vincula el destinatario, reintenta y archiva la última firma', function () use ($config,$admin,$reader,$data,$migration) {
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/021_envio_resguardos.sql');
    for ($attempt=0; $attempt<2; $attempt++) {
        $statement=$migration->query($sql);
        while ($statement->nextRowset()) {}
        $statement->closeCursor();
    }
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method, string $path, array $body = [], array $query = [], ?array $session = null): array =>
        callApi($repo,$path,$body,$session ?? $admin,['method'=>$method,'query'=>$query]);
    $item = $data($api('GET','/equipment',[],['q'=>'COMPRA-PRUEBA-01']))['items'][0]->jsonSerialize();
    $unit = new Inventory\EntityId($item['id']);
    $actor = new Inventory\UserId($admin['body']['user']['id']);
    $fixture = custodyFixture('computo');
    try {
        $copy = $repo->generateCustody($actor,$unit,[
            'date'=>'2026-11-30','amount'=>'100.00','model'=>'Prueba de resguardo por correo','priceId'=>null,
            'savePrice'=>false,'priceLabel'=>null,'version'=>$item['version'],'shared'=>true,
        ],$fixture['template'],'email-document-test');
    } finally { removeCustodyFixture($fixture); }
    $doc = new Inventory\EntityId($copy->documentId);
    $links = '/assets/custody/'.$doc->value.'/confirmations';
    $original = "%PDF-1.4\n% Resguardo por correo de prueba\n%%EOF\n";
    check(callApi($repo,'/custody/'.$doc->value.'/pdf',[],$admin,
        ['method'=>'POST','body'=>$original,'headers'=>['content-type'=>'application/pdf']])['status']===204,'Archiva el PDF original.');
    $signers = array_column($item['responsibles'],null,'payroll');
    $first = new Inventory\EntityId($signers['00030294']['assignmentId']);
    $second = new Inventory\EntityId($signers['00030295']['assignmentId']);
    $older = $data($api('GET','/assets/documents',[],['q'=>'Prueba de confirmación por enlace']))['items'][0];
    check($older['signedByLinkAt']!==null,'El esquema reconoce los resguardos confirmados antes del cambio.');
    $intent = ['assignmentId'=>$first->value,'email'=>'recipient-a@example.test'];
    check($api('POST',$links.'/email',$intent,[],$reader)['status']===403,'Un lector no puede enviar correos.');
    $manual = $data($api('POST',$links,['assignmentId'=>$first->value]),201);
    $public = static fn(string $action, array $body): array =>
        callApi($repo,'/confirmaciones/'.$action,$body,null,['method'=>'POST','ip'=>'127.0.0.198']);
    try {
        $repo->emailCustodyLink($actor,$doc,$first,$intent['email'],static function (): void {
            throw new Inventory\HttpFailure(502,'Fallo de correo simulado.');
        },'simulated-smtp-failure');
        throw new RuntimeException('Debía reportar el error de transporte.');
    } catch (Inventory\HttpFailure $failure) { check($failure->status===502,'Se informa el error de envío.'); }
    check($public('revisar',['token'=>$manual['token'],'payroll'=>'00030294'])['status']===200,'Un error de correo conserva el enlace compartido.');
    $captured = [];
    $deliver = static function (array $delivery) use (&$captured): void {
        $captured[]=$delivery;
    };
    $sent = $repo->emailCustodyLink($actor,$doc,$first,$intent['email'],$deliver,'mock-smtp-first');
    $again = $repo->emailCustodyLink($actor,$doc,$first,null,$deliver,'mock-smtp-retry');
    check($sent===$again && count($captured)===1 && $sent['email']===$intent['email'],'El reintento inmediato reutiliza el envío ya aceptado.');
    $firstDelivery = $captured[0];
    check($firstDelivery['token']!==$manual['token'],'El envío usa un enlace personal independiente del enlace copiado.');
    $url = Inventory\custodyMailLink('https://inventario.example','/Daniel/inventarioIt/','nueva',$firstDelivery['token'],true);
    $message = Inventory\custodyMailMessage($firstDelivery,$url);
    check(str_contains(base64_decode($message['content']),$url) && str_contains($url,'?base=nueva#confirmar-resguardo?'),
        'El correo lleva un enlace a la base del resguardo.');
    check($data($api('GET',$links))['people'][0]['email']===$intent['email'],'Una entrega exitosa guarda el correo en el responsable.');
    $firstLink = ['token'=>$firstDelivery['token'],'payroll'=>'00030294','hash'=>hash('sha256',$original),'accepted'=>true];
    check($public('aceptar',array_replace($firstLink,['payroll'=>'00030295']))['status']===403,'La nómina de otro responsable no autoriza la firma.');
    check($data($public('aceptar',$firstLink))['confirmed'],'Firma desde el enlace enviado.');
    check($data($api('GET','/assets/documents',[],['q'=>'Prueba de resguardo por correo']))['items'][0]['signedByLinkAt']===null,
        'El resguardo compartido sigue abierto con una firma pendiente.');
    $repo->emailCustodyLink($actor,$doc,$second,'recipient-b@example.test',$deliver,'mock-smtp-second');
    check(count($captured)===2 && $captured[1]['email']!==$captured[0]['email'],'Envía cada enlace a su propio responsable.');
    $secondFirst = ['token'=>$captured[1]['token'],'payroll'=>'00030295'];
    $migration->prepare('UPDATE resguardo_confirmaciones SET vence_en=UTC_TIMESTAMP(6)+INTERVAL 1 HOUR WHERE resguardo_id=? AND asignacion_id=?')
        ->execute([$doc->value,$second->value]);
    try {
        $repo->emailCustodyLink($actor,$doc,$second,'recipient-b2@example.test',static function (): void {
            throw new Inventory\HttpFailure(502,'Fallo de correo simulado.');
        },'move-failed');
        throw new RuntimeException('Debía reportar el error de transporte.');
    } catch (Inventory\HttpFailure $failure) { check($failure->status===502,'Se informa el fallo al cambiar de correo.'); }
    check($public('revisar',$secondFirst)['status']===200,'Un envío fallido a otro correo conserva el enlace ya entregado.');
    $repo->emailCustodyLink($actor,$doc,$second,'recipient-b2@example.test',$deliver,'move-ok');
    check(count($captured)===3 && $public('revisar',$secondFirst)['status']===404,'Un envío exitoso a otro correo revoca el enlace anterior.');
    $renewed = $migration->prepare('SELECT vence_en>UTC_TIMESTAMP(6)+INTERVAL 6 DAY FROM resguardo_confirmaciones WHERE resguardo_id=? AND asignacion_id=?');
    $renewed->execute([$doc->value,$second->value]);
    check((int)$renewed->fetchColumn()===1,'Reenviar un enlace pendiente renueva su vigencia.');
    $secondLink = array_replace($firstLink,['token'=>$captured[2]['token'],'payroll'=>'00030295']);
    check($data($public('aceptar',$secondLink))['confirmed'],'Cierra la segunda firma.');
    $archived = $data($api('GET','/assets/documents',[],['q'=>'Prueba de resguardo por correo']))['items'][0];
    check($archived['signedByLinkAt']!==null && $archived['confirmed']===2 && $archived['signedId']===null,
        'Archiva el resguardo firmado por enlace sin exigir un PDF subido.');
    $pdfHeaders = ['method'=>'POST','headers'=>['content-type'=>'application/pdf']];
    check(callApi($repo,'/assets/custody/'.$doc->value.'/signed',[],$admin,$pdfHeaders+['body'=>"%PDF-1.4\n% Otro PDF firmado\n%%EOF\n"])['status']===409,
        'Un resguardo firmado por enlace no acepta otro PDF firmado.');
    $fixture = custodyFixture('computo');
    try {
        $paper = $repo->generateCustody($actor,$unit,[
            'date'=>'2026-11-30','amount'=>'100.00','model'=>'Prueba de resguardo firmado en papel','priceId'=>null,
            'savePrice'=>false,'priceLabel'=>null,'version'=>$item['version'],'shared'=>true,
        ],$fixture['template'],'paper-document-test');
    } finally { removeCustodyFixture($fixture); }
    $paperLinks = '/assets/custody/'.$paper->documentId.'/confirmations';
    check(callApi($repo,'/custody/'.$paper->documentId.'/pdf',[],$admin,$pdfHeaders+['body'=>$original])['status']===204,'Archiva el original en papel.');
    check(callApi($repo,'/assets/custody/'.$paper->documentId.'/signed',[],$admin,$pdfHeaders+['body'=>"%PDF-1.4\n% Firmado en papel\n%%EOF\n"])['status']===201,
        'Guarda el PDF firmado en papel.');
    $paperRows = $migration->prepare('SELECT COUNT(*) FROM resguardo_confirmaciones WHERE resguardo_id=?');
    check($api('POST',$paperLinks,['assignmentId'=>$first->value])['status']===409,'Un resguardo con PDF firmado no genera enlaces.');
    try {
        $repo->emailCustodyLink($actor,new Inventory\EntityId($paper->documentId),$first,$intent['email'],$deliver,'paper-mail');
        throw new RuntimeException('Debía rechazar el envío.');
    } catch (Inventory\HttpFailure $failure) { check($failure->status===409,'Un resguardo con PDF firmado no envía enlaces por correo.'); }
    $paperRows->execute([$paper->documentId]);
    check((int)$paperRows->fetchColumn()===0,'Rechazar el enlace no deja confirmaciones pendientes.');
    foreach ([$paper->documentId,$copy->documentId] as $signedDocument) {
        try {
            $repo->editCustody($actor,new Inventory\EntityId($signedDocument),['date'=>'2026-12-01','amount'=>'1.00','model'=>'Edición bloqueada'],new Inventory\CustodyTemplate(),'edit-signed');
            throw new RuntimeException('Debía bloquear la edición.');
        } catch (Inventory\HttpFailure $failure) { check($failure->status===409,'Un resguardo firmado no se edita.'); }
    }
});

scenario('MariaDB acta por correo: envía y firma la revisión exacta sin cerrar la devolución', function () use ($config,$data,$admin,$reader,$returnInputs,$migration) {
    $migration->exec('DELETE FROM auth_limites');
    for ($n=0; $n<2; $n++) {
        foreach (['022_firma_actas_devolucion.sql','023_envio_actas_devolucion.sql'] as $file) {
            $statement=$migration->query(file_get_contents(dirname(__DIR__).'/database/migrations/'.$file));
            while ($statement->nextRowset()) {}
            $statement->closeCursor();
        }
    }
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method,string $path,array $body=[],array $query=[],bool $readOnly=false): array=>
        callApi($repo,$path,$body,$readOnly ? $reader : $admin,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.106']);
    $catalogs=$repo->catalogs();
    $model=array_values(array_filter($catalogs->models,static fn($item)=>$item->active && $item->type->value==='LAPTOP'))[0];
    $states=array_column($repo->equipmentOptions()['states'],'id','code');
    $base=['type'=>'LAPTOP','code'=>null,'serial'=>null,'modelId'=>$model->id,'stateId'=>$states['ALMACEN'],
        'hostname'=>null,'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'version'=>null,'parentId'=>null,
        'destination'=>null,'purchaseDate'=>'2026-11-29'];
    $checks=$equipmentIds=[];
    foreach (['ACTA-ENLACE-01','ACTA-ENLACE-02'] as $serial) {
        $input=array_replace($base,['serial'=>$serial]);
        $unit=$data($api('POST','/equipment',$input),201)['item']->jsonSerialize();
        $assigned=$data($api('PATCH','/equipment/'.$unit['id'],array_replace($input,[
            'version'=>$unit['version'],'stateId'=>$states['OPERATIVO'],
            'destination'=>['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
                'responsibleId'=>null,'responsibleName'=>'Persona de acta por enlace','payroll'=>'00992211'],
        ])))['item']->jsonSerialize();
        $assignment=$assigned['responsibles'][0]['assignmentId'];
        [, $check]=$returnInputs($assignment);
        $checks[]=$check+['assignmentId'=>$assignment,'completeness'=>'COMPLETO','handover'=>[
            'reset'=>'REALIZADO','credentialChange'=>'REALIZADO','documents'=>'Acta de prueba','destination'=>'ALMACEN',
        ]];
        $equipmentIds[]=$unit['id'];
    }
    $person=$checks[0]['responsibleId'];
    check($person===$checks[1]['responsibleId'],'El acta se prepara para el dueño de ambas asignaciones.');
    $path='/assets/responsibles/'.$person.'/returns';
    $drafts=$data($api('POST',$path,['items'=>$checks]));
    $versions=static fn(array $items): array=>array_map(static fn(array $item): array=>
        ['assignmentId'=>$item['assignmentId'],'version'=>$item['draft']['version']],$items);
    $linkPath='/assets/actas-firma/asignacion/'.$checks[0]['assignmentId'];
    $pdf="%PDF-1.4\n% Acta confirmada en prueba local\n%%EOF\n";
    $issue=static fn(array $items): array=>callApi($repo,$linkPath,[],$admin,[
        'method'=>'POST','headers'=>['content-type'=>'multipart/form-data; boundary=fixture'],
        'returnFields'=>['items'=>json_encode($items)],'readReturnPdf'=>static fn(): string=>$pdf,
    ]);
    check($issue($versions($drafts))['status']===409,'El enlace exige haber generado el acta del checklist.');
    $printed=$data($api('POST',$path.'/print',['items'=>$versions($drafts)]));
    check($issue([$versions($printed)[0]])['status']===409,'Rechaza un enlace que omite un equipo del acta conjunta.');
    $link=$data($issue($versions($printed)),201);
    $replacement=$data($issue($versions($printed)),201);
    check($link['id']===$replacement['id'] && $link['token']!==$replacement['token'],'Reemplaza el enlace en una misma revisión.');
    $public=static fn(string $action,array $body): array=>callApi($repo,'/confirmaciones-acta/'.$action,$body,null,
        ['method'=>'POST','ip'=>'127.0.0.199']);
    $proof=['token'=>$replacement['token'],'payroll'=>'00992211'];
    check($public('revisar',array_replace($proof,['token'=>$link['token']]))['status']===404,'El enlace anterior deja de ser válido.');
    check($public('revisar',array_replace($proof,['payroll'=>'00992212']))['status']===403,'El enlace exige la nómina correspondiente.');
    check($data($public('revisar',$proof))['model']==='2 equipos','Se presenta una sola acta conjunta.');
    $original=$public('documento',$proof);
    check($original['status']===200 && $original['body']->bytes===$pdf && $original['headers']['Content-Type']==='application/pdf',
        'El usuario revisa el PDF guardado en el enlace.');
    $actor=new Inventory\UserId($admin['body']['user']['id']);
    $recipient='persona-acta@example.test';
    $document=new Inventory\EntityId($replacement['id']);
    check($api('POST','/assets/actas-firma/'.$document->value.'/email',['email'=>$recipient],[],true)['status']===403,
        'Una cuenta de consulta no puede enviar actas.');
    $sendAttempt=null;
    try {
        $repo->emailReturnSignature($actor,$document,$recipient,static function (array $delivery) use (&$sendAttempt): void {
            $sendAttempt=$delivery;
            throw new Inventory\HttpFailure(502,'Falla de correo simulada.');
        },'fallo-correo-acta');
        throw new RuntimeException('Se esperaba la falla del correo.');
    } catch (Inventory\HttpFailure $failure) {
        check($failure->status===502,'El remitente devuelve el error de entrega.');
    }
    check($sendAttempt && $public('revisar',array_replace($proof,['token'=>$sendAttempt['token']]))['status']===404,
        'Un intento fallido queda invalidado.');
    $sent=[];
    $deliver=static function (array $delivery) use (&$sent): void { $sent[]=$delivery; };
    $firstSend=$repo->emailReturnSignature($actor,$document,$recipient,$deliver,'envio-acta');
    check($firstSend===$repo->emailReturnSignature($actor,$document,null,$deliver,'reintento-acta') && count($sent)===1,
        'Reintentar el mismo envío de inmediato conserva su estado y evita duplicarlo.');
    check($firstSend['email']===$recipient && $data($api('GET',$linkPath))['signature']['sentAt']===$firstSend['sentAt'],
        'El acta muestra el último correo aceptado.');
    $previousMailProof=array_replace($proof,['token'=>$sent[0]['token']]);
    check($public('documento',$previousMailProof)['body']->bytes===$pdf,'El enlace enviado abre el mismo PDF del acta.');
    $repo->emailReturnSignature($actor,$document,'correo-corregido@example.test',$deliver,'corregir-correo-acta');
    check(count($sent)===2 && $public('revisar',$previousMailProof)['status']===404 && $public('revisar',$proof)['status']===200,
        'Corregir el destinatario revoca el correo anterior y conserva el enlace copiado.');
    foreach ($checks as $index=>&$check) { $check['version']=$printed[$index]['draft']['version']; }
    unset($check);
    $checks[0]['accessories']='Cargador y adaptador';
    $changed=$data($api('POST',$path,['items'=>$checks]));
    check($public('aceptar',$proof+['hash'=>hash('sha256',$pdf),'accepted'=>true])['status']===409,
        'Editar un checklist invalida la firma de toda la revisión anterior.');
    $current=$data($api('POST',$path.'/print',['items'=>$versions($changed)]));
    $newLink=$data($issue($versions($current)),201);
    $repo->emailReturnSignature($actor,new Inventory\EntityId($newLink['id']),null,$deliver,'envio-acta-actualizada');
    $url=Inventory\custodyMailLink('https://inventario.example','/Daniel/inventarioIt/','nueva',$sent[2]['token'],true,true);
    $message=Inventory\custodyMailMessage($sent[2],$url,true);
    check(str_contains($url,'?base=nueva#confirmar-acta?') && str_contains(base64_decode($message['content']),'Firmar devolución'),
        'El correo abre la pantalla de devolución en la base del acta.');
    $accept=['token'=>$sent[2]['token'],'payroll'=>'00992211','hash'=>hash('sha256',$pdf),'accepted'=>true];
    check($public('aceptar',array_replace($accept,['hash'=>str_repeat('a',64)]))['status']===409,'La firma se vincula al hash exacto del PDF.');
    check($data($public('aceptar',$accept))['confirmed'] && $data($public('aceptar',$accept))['confirmed'],'La firma admite un reintento sin duplicarse.');
    foreach ($checks as $index=>$check) {
        $record=$data($api('GET','/assets/actas-firma/asignacion/'.$check['assignmentId']))['signature'];
        check($record['id']===$newLink['id'] && $record['confirmedAt']!==null && $record['verification']==='ENLACE_NOMINA',
            'Ambos equipos muestran la misma firma y constancia.');
        $detail=$data($api('GET','/assets/assignments/'.$check['assignmentId'].'/return'));
        check($detail['active'] && $detail['draft']['movementId']===null,'La firma del responsable conserva pendiente la recepción de TI.');
        $trace=$data($api('GET','/assets/trace',[],['equipmentId'=>$equipmentIds[$index],'type'=>'FIRMA_ACTA_DEVOLUCION']));
        check($trace['total']===1,'El histórico registra una firma por equipo.');
    }
    $file=$api('GET','/assets/actas-firma/'.$newLink['id'].'/pdf');
    check($file['status']===200 && $file['body']->bytes===$pdf,'TI puede descargar el PDF exacto confirmado.');
    check($api('GET','/assets/actas-firma/'.$newLink['id'].'/pdf',[],[],true)['status']===403,'La constancia queda restringida a TI.');
    $token=$migration->prepare('SELECT token_sha256 FROM actas_devolucion_firmas WHERE id=?');
    $token->execute([$newLink['id']]);
    check(hash_equals(hash('sha256',$newLink['token'],true),$token->fetchColumn()),'La base conserva únicamente el hash del enlace.');
});

scenario('MariaDB devoluciones: cierre con área desactivada, checklist obligatorio y búsquedas con acentos', function () use ($config,$admin,$data,$migration,$returnInputs) {
    $migration->exec('DELETE FROM auth_limites');
    $purchases = $migration->query(file_get_contents(dirname(__DIR__).'/database/migrations/019_compras_instalaciones.sql'));
    while ($purchases->nextRowset()) {}
    $purchases->closeCursor();
    $repo = new Inventory\DatabaseRepository($config);
    $api = static fn(string $method, string $path, array $body = [], array $query = []): array =>
        callApi($repo,$path,$body,$admin,['method'=>$method,'query'=>$query,'ip'=>'127.0.0.106']);
    $options = $repo->equipmentOptions();
    $catalogs = $options['catalogs'];
    $states = array_column($options['states'],'id','code');
    $model = array_values(array_filter($catalogs->models,static fn($m): bool=>$m->type->value==='LAPTOP' && $m->active))[0];
    $base = ['type'=>'LAPTOP','code'=>null,'serial'=>null,'modelId'=>$model->id,'stateId'=>$states['ALMACEN'],'hostname'=>null,
        'description'=>null,'notes'=>null,'imeis'=>[],'line'=>null,'version'=>null,'parentId'=>null,'destination'=>null,'purchaseDate'=>'2026-11-29'];
    $assign = static function (string $serial, string $person, string $payroll) use ($api,$data,$base,$states,$catalogs): array {
        $input = array_replace($base,['serial'=>$serial]);
        $unit = $data($api('POST','/equipment',$input),201)['item']->jsonSerialize();
        return $data($api('PATCH','/equipment/'.$unit['id'],array_replace($input,['version'=>$unit['version'],'stateId'=>$states['OPERATIVO'],
            'destination'=>['areaId'=>$catalogs->areas[0]->id,'locationId'=>$catalogs->locations[0]->id,
                'responsibleId'=>null,'responsibleName'=>$person,'payroll'=>$payroll]])))['item']->jsonSerialize();
    };
    $handover = ['reset'=>'REALIZADO','credentialChange'=>'REALIZADO','documents'=>'Prueba','destination'=>'ALMACEN'];
    $receipt = static fn(string $version): array => ['version'=>$version,'printed'=>true,'deliveredBy'=>'Persona de prueba','receivedBy'=>'TI de prueba','evidence'=>'Acta firmada'];

    // Un área desactivada después de la asignación no bloquea la devolución.
    $unit = $assign('DEVOLUCION-AREA-INACTIVA','Persona de área cerrada','00040001');
    [$path,$prepare] = $returnInputs($unit['responsibles'][0]['assignmentId']);
    $draft = $data($api('POST',$path,$prepare+['completeness'=>'COMPLETO','handover'=>$handover]))['draft'];
    $printed = $data($api('POST',$path.'/print',['version'=>$draft['version']]))['draft'];
    $migration->prepare('UPDATE areas SET activo=0 WHERE id=?')->execute([$unit['areaId']]);
    try {
        $closed = $api('POST',$path.'/complete',$receipt($printed['version']));
        check($closed['status']===200,'La devolución cierra aunque el área se haya desactivado: '.json_encode($closed['body'],JSON_UNESCAPED_UNICODE));
    } finally { $migration->prepare('UPDATE areas SET activo=1 WHERE id=?')->execute([$unit['areaId']]); }
    $after = $api('GET','/equipment/'.$unit['id'])['body']->jsonSerialize();
    check($after['responsibles']===[] && $after['stateCode']==='ALMACEN','El equipo queda en almacén sin responsable.');

    // Sin el checklist de entrega no se cierra una devolución que libera el equipo.
    $unit = $assign('DEVOLUCION-SIN-CHECKLIST','Persona sin checklist','00040002');
    [$path,$prepare] = $returnInputs($unit['responsibles'][0]['assignmentId']);
    $draft = $data($api('POST',$path,$prepare+['completeness'=>'COMPLETO']))['draft'];
    $printed = $data($api('POST',$path.'/print',['version'=>$draft['version']]))['draft'];
    check($api('POST',$path.'/complete',$receipt($printed['version']))['status']===409,'Exige el checklist de entrega para cerrar.');
    $still = $api('GET','/equipment/'.$unit['id'])['body']->jsonSerialize();
    check(count($still['responsibles'])===1 && $still['stateCode']==='OPERATIVO','Un cierre rechazado no deja el equipo a medias.');

    // El cambio de credenciales del checklist no es un secreto; las contraseñas sí se ocultan.
    $audit = Inventory\publicAudit(['handover'=>['credentialChange'=>'REALIZADO'],'password'=>'x','token'=>'y']);
    check($audit['handover']['credentialChange']==='REALIZADO' && $audit['password']==='[Protegido]' && $audit['token']==='[Protegido]',
        'El histórico muestra el checklist y protege contraseñas.');

    // Los días del filtro del histórico son los de Querétaro: 01:00 UTC del 21 es la noche del 20.
    $event = $data($api('GET','/history',[],['equipmentId'=>$unit['id']]))['items'][0]['id'];
    $migration->prepare("UPDATE auditoria_eventos SET ocurrido_en='2026-12-21 01:00:00.000000' WHERE id=?")->execute([$event]);
    $inDay = static fn(array $range): bool => in_array($event,array_column($data($api('GET','/history',[],['equipmentId'=>$unit['id']]+$range))['items'],'id'),true);
    check($inDay(['from'=>'2026-12-20','to'=>'2026-12-20']) && !$inDay(['from'=>'2026-12-21','to'=>'2026-12-21']),
        'El histórico filtra por el día local de la pantalla, no por el día UTC.');

    // Buscar con acentos no rompe las pantallas que comparan contra columnas ASCII.
    foreach (['/admins','/history','/equipment/reports/phones'] as $route) {
        foreach (['José','ñ','😀'] as $term) {
            check($api('GET',$route,[],['q'=>$term])['status']===200,'La búsqueda "'.$term.'" funciona en '.$route.'.');
        }
    }
});


scenario('MariaDB conteo físico: lecturas, repetidas, fuera de alcance, faltantes y cierre', function () use ($migration,$api,$data) {
    $sql = file_get_contents(dirname(__DIR__).'/database/migrations/024_conteo_fisico.sql');
    for ($n=0; $n<2; $n++) { $statement=$migration->query($sql); while ($statement->nextRowset()) {} $statement->closeCursor(); }
    check($api('POST','/counts',['name'=>'Conteo','areaId'=>null],[],true)['status']===403,'Una cuenta de consulta no inicia conteos.');
    $areaId = (string)$migration->query('SELECT id FROM areas WHERE activo=1 ORDER BY id LIMIT 1')->fetchColumn();
    check($api('POST','/counts',['name'=>'Conteo','areaId'=>'999999999'])['status']===400,'El conteo exige un área activa.');
    $count = $data($api('POST','/counts',['name'=>'Conteo de prueba','areaId'=>null]),201);
    check($count['expected']>=2 && $count['found']===0 && $count['missing']===$count['expected'],'Un conteo nuevo espera todos los equipos activos.');
    $ids = $migration->query("SELECT e.id,e.numero_serie,e.codigo_inventario FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id
        WHERE s.codigo NOT IN ('BAJA','LEGADO_3') AND e.numero_serie IS NOT NULL ORDER BY e.id LIMIT 2")->fetchAll();
    $path = '/counts/'.$count['id'].'/scans';
    $first = $data($api('POST',$path,['equipmentId'=>(string)$ids[0]['id']]));
    check($first['result']==='ENCONTRADO' && $first['count']['found']===1,'Escanear la etiqueta marca el equipo como encontrado.');
    check($data($api('POST',$path,['equipmentId'=>(string)$ids[0]['id']]))['result']==='REPETIDO','Leer dos veces el mismo equipo no cuenta doble.');
    $bySerial = $data($api('POST',$path,['code'=>$ids[1]['numero_serie']]));
    check($bySerial['result']==='ENCONTRADO' && $bySerial['count']['found']===2,'Capturar el serial a mano también cuenta.');
    check($api('POST',$path,['code'=>'NO-EXISTE-XYZ'])['status']===404,'Un código desconocido no se registra.');
    check($api('POST',$path,['equipmentId'=>'1','code'=>'x'])['status']===400,'La lectura solo acepta un identificador.');
    $retired = $migration->query("SELECT e.id FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id WHERE s.codigo='BAJA' LIMIT 1")->fetchColumn();
    if ($retired !== false) {
        check($data($api('POST',$path,['equipmentId'=>(string)$retired]))['result']==='FUERA_DE_ALCANCE','Un equipo dado de baja que aparece se marca como inesperado.');
    }
    $detail = $data($api('GET','/counts/'.$count['id'],[],[],true));
    check($detail['found']===2 && $detail['missing']===$detail['expected']-2 && count($detail['missingItems'])===min(500,$detail['missing']),
        'El detalle lista los equipos que faltan por encontrar.');
    $closed = $data($api('POST','/counts/'.$count['id'].'/close',[]));
    check($closed['closedAt']!==null && $closed['found']===2 && count($closed['missingItems'])===min(500,$closed['expected']-2),
        'Al cerrar se conserva el resultado con la lista de faltantes.');
    check($api('POST',$path,['equipmentId'=>(string)$ids[0]['id']])['status']===409 && $api('POST','/counts/'.$count['id'].'/close',[])['status']===409,
        'Un conteo cerrado no admite más lecturas ni otro cierre.');
    check((int)$migration->query("SELECT COUNT(*) FROM auditoria_eventos WHERE accion IN ('CONTEO_FISICO_INICIADO','CONTEO_FISICO_CERRADO')")->fetchColumn()===2,
        'El inicio y el cierre del conteo quedan auditados.');
    $scoped = $data($api('POST','/counts',['name'=>'Solo un área','areaId'=>$areaId]),201);
    check($scoped['areaId']===$areaId && $scoped['expected']<=$count['expected'],'Un conteo por área solo espera los equipos de esa área.');
    check($data($api('GET','/counts',[],[],true))['items'][0]['id']===$scoped['id'],'La lista muestra primero el conteo más reciente.');
});

scenario('MariaDB valor del parque: importe del último resguardo por área, sin convertir monedas', function () use ($migration,$api,$data) {
    $report = $data($api('GET','/equipment/reports/value',[],[],true));
    $active = (int)$migration->query("SELECT COUNT(*) FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id WHERE s.codigo NOT IN ('BAJA','LEGADO_3')")->fetchColumn();
    check($report['totals']['equipment']===$active && array_sum(array_column($report['items'],'equipment'))===$active,'Cada equipo vigente cuenta en una sola área.');
    $latest = $migration->query("SELECT COALESCE(SUM(CASE WHEN d.moneda='MXN' THEN d.precio_monto END),0) AS mxn,COALESCE(SUM(CASE WHEN d.moneda='USD' THEN d.precio_monto END),0) AS usd,COUNT(*) AS n
        FROM resguardos d JOIN equipos e ON e.id=d.equipo_id JOIN estados_equipo s ON s.id=e.estado_id
        WHERE s.codigo NOT IN ('BAJA','LEGADO_3') AND d.id=(SELECT MAX(x.id) FROM resguardos x WHERE x.equipo_id=d.equipo_id AND x.precio_monto IS NOT NULL)")->fetch();
    check($report['totals']['valued']===(int)$latest['n'] && abs((float)$report['totals']['mxn']-(float)$latest['mxn'])<0.005
        && abs((float)$report['totals']['usd']-(float)$latest['usd'])<0.005,'El total suma el último importe de cada equipo, por moneda.');
    check($api('GET','/equipment/reports/value',[],['q'=>'x'])['status']===400,'El reporte no admite filtros desconocidos.');
});
