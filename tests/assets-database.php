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
    check($phone['kind'] === 'equipo' && $phone['type'] === 'TELEFONO' && $phone['assignmentId'] !== null, 'Vínculo con el inventario.');
    check($api('POST','/assets',$profile,[],true)['status'] === 403, 'El lector no crea activos.');
    $asset = $data($api('POST','/assets',$profile),201);
    check($asset['confidentiality'] === 'ALTA' && $asset['owner'] === 'Ingeniería', 'Guarda clasificación e impacto.');
    check($api('POST','/assets',$profile)['status'] === 409, 'Código único.');
    $path = '/assets/catalogo/' . $asset['id'];
    $link = $data($api('POST',$path.'/links',['kind'=>'equipo','id'=>$phone['id']]),201);
    check($data($api('GET',$path))['links'][0]['id'] === $link['id'], 'Apoyo vinculado.');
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
    $data($api('POST',$url,$event),201);
    check($data($api('GET',$path))['asset']['lastVerified'] === $event['date'], 'Fecha de verificación confirmada.');
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'verification'=>'due']))['total'] === 0, 'Verificación vigente.');
    $data($api('POST',$url,array_replace($event,['outcome'=>'NO_LOCALIZADO'])),201);
    check($data($api('GET','/assets',[],['q'=>$phone['code'],'verification'=>'due']))['total'] === 1, 'La última verificación requiere seguimiento.');
    $controls = array_fill_keys(Inventory\ASSET_CONTROLS,'VERIFICADO');
    $security = array_replace($event,['type'=>'SEGURIDAD','outcome'=>'REVISADO','controls'=>$controls]);
    check($data($api('POST',$url,$security),201)['controls'] === $controls, 'Controles persistidos.');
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
    $data($api('POST',$path.'/movements',$disposal),201);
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
        check(str_contains($zip->getFromName('xl/worksheets/sheet3.xml'),'Resguardo firmado de prueba'), 'Evidencia vinculada a la asignación.');
        check(str_contains($zip->getFromName('xl/worksheets/sheet5.xml'),'Acta de prueba'), 'Evidencia de disposición.');
        $zip->close();
        if (getenv('TEST_ASSET_REPORT')) { file_put_contents(getenv('TEST_ASSET_REPORT'),$bytes); }
    } finally { unlink($temp); }
});
