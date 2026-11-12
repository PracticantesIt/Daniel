<?php
declare(strict_types=1);
require __DIR__ . '/support.php';
if (!getenv('TEST_DB_HOST')) { echo "Integración de activos pendiente de MariaDB de pruebas.\n"; exit; }
if (getenv('TEST_DB_NAME') !== 'inventario_test') { throw new RuntimeException('Solo se permite inventario_test.'); }

$config = [
    'host'=>getenv('TEST_DB_HOST'), 'port'=>(int)(getenv('TEST_DB_PORT') ?: 3306),
    'user'=>getenv('TEST_DB_USER'), 'password'=>getenv('TEST_DB_PASS'), 'database'=>'inventario_test',
];
$repo = new Inventory\DatabaseRepository($config);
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
    'classification'=>'CONFIDENCIAL','confidentiality'=>'ALTA','integrity'=>'ALTA','availability'=>'MEDIA',
    'status'=>'ACTIVO','notes'=>'Planos de Ingeniería','version'=>null,
];
$event = [
    'type'=>'VERIFICACION','date'=>gmdate('Y-m-d'),'outcome'=>'PRESENTE','detail'=>null,
    'evidence'=>null,'vendor'=>null,'approvedBy'=>null,'controls'=>null,'assignmentId'=>null,'version'=>null,
];

$phone = null;
$asset = null;
scenario('MariaDB activos: equipos previos, clasificación y vínculos con auditoría', function () use ($api,$data,$profile,&$phone,&$asset) {
    $found = $data($api('GET','/assets',[],['q'=>'TEL-PRUEBA-01'],true));
    check($found['total'] === 1, 'Equipo anterior visible sin ficha de control.');
    $phone = $found['items'][0];
    $pending = $data($api('GET','/assets/pending',[],[],true));
    check($pending['receipt'] > 0 && $pending['owner'] > 0, 'Pendientes sobre equipos existentes.');
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'pending'=>'receipt']))['total'] === 1, 'El contador y el filtro usan el mismo criterio.');
    check($api('GET','/assets',[],['pending'=>'invalido'])['status'] === 400, 'Filtros de pendientes validados.');
    check($phone['kind'] === 'equipo' && $phone['type'] === 'TELEFONO' && $phone['assignmentId'] !== null, 'Vínculo con el inventario.');
    check($api('POST','/assets',$profile,[],true)['status'] === 403, 'El lector no crea activos.');
    $asset = $data($api('POST','/assets',$profile),201);
    check($asset['confidentiality'] === 'ALTA' && $asset['owner'] === 'Ingeniería', 'Guarda clasificación e impacto.');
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

scenario('MariaDB activos: evidencia, revisión de seguridad y devolución transaccional', function () use ($api,$data,$event,&$phone) {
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
    check($api('POST',$url,array_replace($ret,['assignmentId'=>'999999']))['status'] === 409, 'Asignación obsoleta.');
    check($data($api('POST',$url,$ret),201)['custodian'] === $phone['custodian'], 'Custodio anterior conservado.');
    check($data($api('GET',$path))['asset']['assignmentId'] === null, 'Asociación cerrada.');
    check($api('POST',$url,$ret)['status'] === 409, 'La repetición no duplica la devolución.');
    check($data($api('GET',$url))['total'] === 5, 'Movimientos completos.');
});

scenario('MariaDB activos: disposición posterior a la baja y Excel con seis pestañas', function () use ($api,$data,$profile,$event,$asset) {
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
    $bytes = $response['body']->bytes;
    $temp = tempnam(sys_get_temp_dir(), 'test-asset-xlsx-');
    file_put_contents($temp,$bytes);
    try {
        $zip = new ZipArchive();
        check($zip->open($temp) === true, 'ZIP válido.');
        check(substr_count($zip->getFromName('xl/workbook.xml'),'<sheet ') === 6, 'Seis pestañas.');
        $xml = $zip->getFromName('xl/worksheets/sheet1.xml');
        check(str_contains($xml,'=Prueba de texto') && !str_contains($xml,'<f>'), 'Datos tratados como texto literal.');
        check(str_contains($xml,'Activos de apoyo') && str_contains($xml,'000000000000001'), 'Relaciones de apoyo e IMEI en el registro.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet3.xml'),'Resguardo firmado de prueba'), 'Evidencia vinculada a la asignación.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet5.xml'),'Acta de prueba'), 'Evidencia de disposición.');
        $zip->close();
        if (getenv('TEST_ASSET_REPORT')) { file_put_contents(getenv('TEST_ASSET_REPORT'),$bytes); }
    } finally { unlink($temp); }
});

scenario('MariaDB bajas: revisiones auditadas y devolución de la asignación exacta', function () use ($api,$data,$repo,$config,$event) {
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

    $resolve = static fn(array $item, string $outcome, string $evidence): array =>
        $api('PATCH',$url.'/items/'.$item['id'],['outcome'=>$outcome,'date'=>$event['date'],'evidence'=>$evidence]);
    $equipmentRoute = '/assets/equipo/' . $equipment['id'];
    $pdo = new PDO('mysql:host='.$config['host'].';port='.$config['port'].';dbname='.$config['database'],
        $config['user'],$config['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $pdo->exec("CREATE TRIGGER test_departure_rollback BEFORE UPDATE ON activos_salida_items FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture rollback'");
    try {
        check($resolve($first,'COMPLETADO','Devolución 01')['status'] === 503, 'Simula el fallo al resolver el punto.');
        check($data($api('GET',$equipmentRoute))['asset']['assignmentId'] === $first['assignmentId'], 'El fallo conserva la asignación.');
        check($data($api('GET',$equipmentRoute.'/movements'))['total'] === 0, 'El fallo revierte el movimiento.');
    } finally { $pdo->exec('DROP TRIGGER test_departure_rollback'); }

    $resolved = $data($resolve($first,'COMPLETADO','Devolución 01'));
    $movement = array_column($resolved['items'],null,'id')[$first['id']]['movementId'];
    check($movement !== null && $data($api('GET',$equipmentRoute))['asset']['assignmentId'] === null, 'Resuelve el punto y cierra la custodia.');
    $data($resolve($first,'COMPLETADO','Devolución 01'));
    check($data($api('GET',$equipmentRoute.'/movements'))['total'] === 1, 'Un reintento no duplica la devolución.');

    $newCustodian = $create('BAJA-PRUEBA-2','Otro custodio de prueba',200);
    check($resolve($second,'COMPLETADO','Sin devolución')['status'] === 409, 'No cierra la asignación de otro custodio.');
    $data($resolve($second,'EXCEPCION','Reasignado antes de la devolución · Ticket PR-02'));
    check($data($api('GET','/assets/equipo/'.$reassigned['id']))['asset']['custodian'] === $newCustodian['responsible'], 'El nuevo custodio permanece.');
    $data($resolve($access,'COMPLETADO','Ticket de retiro ACC-01'));
    $data($resolve($badge,'COMPLETADO','Acta de recepción de gafete'));

    $late = $create('BAJA-PRUEBA-3',$person);
    check($api('POST',$url.'/close')['status'] === 409, 'Detecta una asignación agregada durante el expediente.');
    $sync = $data($api('POST',$url.'/sync'));
    $lateItem = array_column($sync['items'],null,'equipmentId')[$late['id']];
    $existing = $data($api('POST','/assets/equipo/'.$late['id'].'/movements',array_replace($event,[
        'type'=>'DEVOLUCION','outcome'=>'RECIBIDO','assignmentId'=>$lateItem['assignmentId'],'evidence'=>'Acta existente',
    ])),201);
    $linked = $data($resolve($lateItem,'COMPLETADO','Acta existente'));
    check(array_column($linked['items'],null,'id')[$lateItem['id']]['movementId'] === $existing['id'], 'Vincula la devolución de la misma asignación.');
    $closed = $data($api('POST',$url.'/close'));
    check($closed['departure']['closedAt'] !== null && $closed['departure']['pending'] === 0, 'El expediente cierra con la evidencia registrada.');
    check($api('POST',$url.'/items',['concept'=>'Tardío'])['status'] === 409, 'Cierre conserva el expediente.');
    check($data($api('GET',$endpoint,[],['status'=>'closed','q'=>'RH-PRUEBA-01']))['total'] === 1, 'Consulta expedientes cerrados por folio.');
    $audit = $data($api('GET','/history',[],['entity'=>'activos','q'=>'BAJA_PERSONAL_CERRADA']));
    check($audit['total'] === 1 && $audit['items'][0]['entityId'] === $id, 'Cierre en el histórico.');
});
