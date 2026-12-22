<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/* Rutas de devoluciones individuales y por responsable, y validación de sus datos de entrada. */

function operationalDate(mixed $value): string
{
    $date = assetDate($value);
    $today = (new \DateTimeImmutable('now',new \DateTimeZone('America/Mexico_City')))->format('Y-m-d');
    if ($date > $today) { throw new HttpFailure(400,'La fecha debe ser hoy o anterior.'); }
    return $date;
}

function handleAssetReturns(string $method, array $parts, array $body, AssetReturnRepository $repo, UserId $actor, string $requestId, ?string $pdf = null): array
{
    $assignment = new EntityId($parts[1]);
    $action = $parts[2] ?? 'prepare';
    if ($method === 'GET' && $action === 'prepare') { return [200,$repo->returnDetail($assignment)]; }
    if ($method !== 'POST') { throw new HttpFailure(405,'Método no permitido.'); }
    if ($action === 'prepare') { $input = returnPrepareInput($body); }
    elseif ($action === 'complete') { $input = returnReceiptInput($body,$pdf); }
    else {
        exactFields($body,['version']);
        $input = ['version'=>dataVersion($body['version'])];
    }
    return [200,$repo->updateReturn($actor,$assignment,$action,$input,$requestId)];
}

function returnPrepareInput(array $body): array
{
    exactFields($body,['version','identityConfirmed','responsibleId','identifier','date','accessories','condition','damage','backup',
        ...(array_key_exists('completeness',$body)?['completeness']:[]),
        ...(array_key_exists('valuation',$body)?['valuation']:[]),
        ...(array_key_exists('receivedBy',$body)?['receivedBy']:[]),
        ...(array_key_exists('handover',$body)?['handover']:[])]);
    if ($body['identityConfirmed'] !== true) { throw new HttpFailure(400,'Confirma la identidad de quien devuelve el equipo.'); }
    $input = [
        'version'=>$body['version'] === null ? null : dataVersion($body['version']),
        'responsibleId'=>EntityId::parse($body['responsibleId'])->value,
        'identifier'=>dataText($body['identifier'],100), 'date'=>operationalDate($body['date']),
        'accessories'=>dataText($body['accessories'],750,true),
        'condition'=>assetChoice($body['condition'],['BUENO','DESGASTE','DANADO'],'Selecciona el estado físico.'),
        'damage'=>dataText($body['damage'],750,true),'backup'=>optionalText($body['backup'],500,true),
        'receivedBy'=>optionalText($body['receivedBy'] ?? null,180),
        'completeness'=>isset($body['completeness'])
            ? assetChoice($body['completeness'],['COMPLETO','INCOMPLETO'],'Indica si el equipo se entregó completo.') : null,
        'handover'=>array_key_exists('handover',$body) ? handoverInput($body['handover']) : null,
    ];
    if (isset($body['valuation'])) {
        if (!$body['valuation'] instanceof \stdClass) { throw new HttpFailure(400,'Captura el importe y la moneda del faltante.'); }
        $valuation = get_object_vars($body['valuation']);
        exactFields($valuation,['amount','currency']);
        $amount = new Money($valuation['amount']);
        if ($amount->cents === 0) { throw new HttpFailure(400,'El valor del faltante debe ser mayor que cero.'); }
        $input['valuation'] = ['amount'=>$amount->value,'currency'=>Currency::parse($valuation['currency'])->value];
    }
    return $input;
}

function returnReceiptInput(array $body, ?string $pdf, bool $group = false): array
{
    exactFields($body,['printed','deliveredBy','receivedBy',...($group ? [] : ['version']),...($pdf === null ? ['evidence'] : [])]);
    if ($body['printed'] !== true) { throw new HttpFailure(400,'Confirma la entrega y las firmas del acta.'); }
    $input = ['deliveredBy'=>dataText($body['deliveredBy'],180),
        'receivedBy'=>dataText($body['receivedBy'],180),
        'evidence'=>$pdf === null ? dataText($body['evidence'],500) : 'Acta de devolución firmada (PDF)'];
    if ($pdf !== null) {
        validEvidencePdf($pdf);
        $input['pdf'] = $pdf;
    }
    return $group ? $input : ['version'=>dataVersion($body['version'])]+$input;
}

function handleReturnGroup(string $method, array $parts, array $body, AssetReturnRepository $repo, UserId $actor, string $requestId, ?string $pdf = null): array
{
    $person = new EntityId($parts[1]);
    $action = $parts[2] ?? 'prepare';
    if ($method === 'GET' && $action === 'prepare') { return [200,$repo->returnGroup($person)]; }
    if ($method !== 'POST') { throw new HttpFailure(405,'Método no permitido.'); }
    if ($action === 'complete') {
        if ($pdf === null) { throw new HttpFailure(400,'Adjunta el acta conjunta firmada en PDF.'); }
        exactFields($body,['items','printed','deliveredBy','receivedBy']);
        $list = $body['items'];
        try { $list = is_string($list) ? json_decode($list,false,8,JSON_THROW_ON_ERROR) : null; }
        catch (\JsonException) { $list = null; }
        $receipt = returnReceiptInput(array_diff_key($body,['items'=>true]),$pdf,true);
    } else {
        exactFields($body,['items']);
        $list = $body['items'];
        $receipt = [];
    }
    if (!is_array($list) || !array_is_list($list) || !$list) {
        throw new HttpFailure(400,'Selecciona al menos un equipo para el acta.');
    }
    $items = [];
    $dates = [];
    foreach ($list as $entry) {
        if (!$entry instanceof \stdClass) { throw new HttpFailure(400,'Equipo de devolución inválido.'); }
        $fields = get_object_vars($entry);
        $id = EntityId::parse($fields['assignmentId'] ?? null)->value;
        if (isset($items[$id])) { throw new HttpFailure(400,'El equipo ya está seleccionado.'); }
        unset($fields['assignmentId']);
        if ($action === 'prepare') {
            $items[$id] = returnPrepareInput($fields);
            if ($items[$id]['handover'] === null) { throw new HttpFailure(400,'Completa el checklist de cada equipo seleccionado.'); }
            $dates[$items[$id]['date']] = true;
        } elseif ($action === 'reset') {
            exactFields($fields,[]);
            $items[$id] = [];
        } else {
            exactFields($fields,['version']);
            $items[$id] = ['version'=>dataVersion($fields['version'])];
        }
    }
    if (count($dates)>1) { throw new HttpFailure(400,'Usa la misma fecha de devolución para toda el acta.'); }
    return [200,$repo->updateReturnGroup($actor,$person,$action,$items,$receipt,$requestId)];
}

function handoverInput(mixed $value): array
{
    if (!$value instanceof \stdClass) { throw new HttpFailure(400,'Completa la preparación del equipo.'); }
    $data = get_object_vars($value);
    exactFields($data,['reset','credentialChange','documents','destination',...(array_key_exists('review',$data) ? ['review'] : [])]);
    $options = ['REALIZADO','NO_APLICA','PENDIENTE'];
    return [
        ...(array_key_exists('review',$data) ? ['review'=>assetChoice($data['review'],$options,'Indica el resultado de la revisión del equipo.')] : []),
        'reset'=>assetChoice($data['reset'],$options,'Indica el resultado del restablecimiento.'),
        'credentialChange'=>assetChoice($data['credentialChange'],$options,'Indica el resultado del cambio de contraseña del equipo.'),
        'documents'=>dataText($data['documents'],500,true),
        'destination'=>assetChoice($data['destination'],['ALMACEN','MANTENIMIENTO','COMPARTIDO'],'Selecciona el destino del equipo devuelto.'),
    ];
}
