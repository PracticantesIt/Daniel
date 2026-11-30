<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const ASSET_CATEGORIES = ['INFORMACION','HARDWARE','SOFTWARE','RED','OT','SEGURIDAD_FISICA','CLOUD','TERCEROS'];
const ASSET_CLASSES = ['PUBLICA','INTERNA','CONFIDENCIAL','RESTRINGIDA'];
const ASSET_IMPACTS = ['BAJA','MEDIA','ALTA'];
const ASSET_OUTCOMES = [
    'RECEPCION'=>['FIRMADA'],
    'CAMBIO'=>['ACTUALIZACION','UBICACION','OTRO'],
    'VERIFICACION'=>['PRESENTE','NO_LOCALIZADO','DATOS_A_CORREGIR'],
    'INCIDENTE'=>['PERDIDA','ROBO','RECUPERADO'],
    'DEVOLUCION'=>['PENDIENTE','RECIBIDO'],
    'REPARACION'=>['ENVIADO','RECIBIDO'],
    'DISPOSICION'=>['BORRADO_RECICLAJE','DESTRUCCION_FISICA','DESECHO_CERTIFICADO','RECICLAJE'],
    'SEGURIDAD'=>['REVISADO'],
];
const ASSET_CONTROLS = ['bitlocker','defender','intune','mfa','screenLock','antivirus'];
// El seguimiento operativo reinició el 30/11/2026 a las 12:26:14 de Querétaro.
const ASSET_TRACKING_STARTED_UTC = '2026-11-30 18:26:14.000000';
const ASSET_CONTROL_STATES = ['PENDIENTE','VERIFICADO','NO_CUMPLE','NO_APLICA'];
const WIPE_METHODS = ['BORRADO_CRIPTOGRAFICO','SOBRESCRITURA','DESTRUCCION_FISICA','NO_APLICA'];

function secureDisposalInput(array $body): array
{
    exactFields($body,['version','reason','date','authorizedBy','authorization','wipeMethod','wipeEvidence','outcome','evidence','disposedBy']);
    return [
        'version'=>dataVersion($body['version']),'reason'=>dataText($body['reason'],255),'date'=>operationalDate($body['date']),
        'outcome'=>assetChoice($body['outcome'],ASSET_OUTCOMES['DISPOSICION'],'Selecciona el método de disposición final.'),
        'evidence'=>dataText($body['evidence'],500),
        'details'=>[
            'authorizedBy'=>dataText($body['authorizedBy'],180),'authorization'=>dataText($body['authorization'],500),
            'wipeMethod'=>assetChoice($body['wipeMethod'],WIPE_METHODS,'Selecciona cómo se trató la información.'),
            'wipeEvidence'=>dataText($body['wipeEvidence'],500),'disposedBy'=>dataText($body['disposedBy'],180),
        ],
    ];
}

function assetKind(mixed $value): string
{
    if (!in_array($value, ['equipo','catalogo'], true)) { throw new HttpFailure(400, 'Origen de activo inválido.'); }
    return $value;
}

function assetChoice(mixed $value, array $choices, string $message): string
{
    if (!in_array($value, $choices, true)) { throw new HttpFailure(400, $message); }
    return $value;
}

function assetDate(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^(19\d{2}|20\d{2})-(\d{2})-(\d{2})$/D', $value, $parts) ||
        !checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
        throw new HttpFailure(400, 'Selecciona una fecha válida.');
    }
    return $value;
}

function assetProfileInput(string $kind, array $body, bool $editing): array
{
    exactFields($body, ['code','name','category','owner','custodian','department','location','purchaseDate',
        'arrivalDate','provider','licenseStart','licenseEnd','contractReference','classification','confidentiality',
        'integrity','availability','status','notes','version']);
    $physical = $kind === 'equipo';
    $category = assetChoice($body['category'], ASSET_CATEGORIES, 'Categoría de activo inválida.');
    if ($physical && $category === 'INFORMACION') {
        throw new HttpFailure(400, 'Clasifica este equipo como un activo de apoyo.');
    }
    $code = $physical ? null : dataText($body['code'], 50);
    if ($code !== null && !preg_match('/^[A-Za-z0-9._-]+$/D', $code)) {
        throw new HttpFailure(400, 'Usa letras, números, puntos o guiones en el código.');
    }
    $impact = static fn(string $key): ?string => $category === 'INFORMACION' && $body[$key] !== null
        ? assetChoice($body[$key], ASSET_IMPACTS, 'Valoración de impacto inválida.') : null;
    $arrivalDate = $body['arrivalDate'] === null ? null : assetDate($body['arrivalDate']);
    $license = !$physical && $category === 'SOFTWARE';
    $licenseStart = $license && $body['licenseStart'] !== null ? assetDate($body['licenseStart']) : null;
    $licenseEnd = $license && $body['licenseEnd'] !== null ? assetDate($body['licenseEnd']) : null;
    if ($licenseStart !== null && $licenseEnd !== null && $licenseStart > $licenseEnd) {
        throw new HttpFailure(400, 'La fecha de inicio de vigencia no puede ser posterior a su fin.');
    }
    if (!$editing && $body['version'] !== null) { throw new HttpFailure(400, 'Versión inválida para el alta.'); }
    return [
        'version'=>$editing ? dataVersion($body['version']) : null,
        'columns'=>[
            'codigo'=>$code, 'nombre'=>$physical ? null : dataText($body['name'], 180), 'categoria'=>$category,
            'propietario'=>optionalText($body['owner'], 160),
            'custodio'=>$physical ? null : optionalText($body['custodian'], 180),
            'departamento'=>$physical ? null : optionalText($body['department'], 120),
            'ubicacion'=>$physical ? null : optionalText($body['location'], 120),
            'fecha_compra'=>$body['purchaseDate'] === null ? null : assetDate($body['purchaseDate']),
            'fecha_llegada'=>$arrivalDate,
            'proveedor'=>$license ? optionalText($body['provider'], 160) : null,
            'vigencia_desde'=>$licenseStart,
            'vigencia_hasta'=>$licenseEnd,
            'referencia_contrato'=>$license ? optionalText($body['contractReference'], 500) : null,
            'clasificacion'=>$body['classification'] === null ? null : assetChoice($body['classification'], ASSET_CLASSES, 'Clasificación inválida.'),
            'confidencialidad'=>$impact('confidentiality'), 'integridad'=>$impact('integrity'), 'disponibilidad'=>$impact('availability'),
            'estado'=>$physical ? 'ACTIVO' : assetChoice($body['status'], ['ACTIVO','BAJA'], 'Estado de activo inválido.'),
            'descripcion'=>optionalText($body['notes'], 1500, true),
        ],
    ];
}

function assetMovementInput(array $body): array
{
    exactFields($body, ['type','date','outcome','detail','evidence','vendor','approvedBy','controls','assignmentId','version']);
    $type = assetChoice($body['type'], array_keys(ASSET_OUTCOMES), 'Tipo de movimiento inválido.');
    $outcome = assetChoice($body['outcome'], ASSET_OUTCOMES[$type], 'Resultado del movimiento inválido.');
    $detail = optionalText($body['detail'], 1500, true);
    $evidence = optionalText($body['evidence'], 500);
    $vendor = $type === 'REPARACION' ? optionalText($body['vendor'], 160) : null;
    $approvedBy = $type === 'REPARACION' ? optionalText($body['approvedBy'], 160) : null;
    if (in_array($type, ['RECEPCION','DISPOSICION'], true) && $evidence === null) {
        throw new HttpFailure(400, 'Registra la referencia de la evidencia.');
    }
    if (in_array($type, ['CAMBIO','INCIDENTE'], true) && $detail === null) {
        throw new HttpFailure(400, 'Describe el cambio o las acciones realizadas.');
    }
    if ($type === 'REPARACION' && ($vendor === null || ($outcome === 'ENVIADO' && $approvedBy === null))) {
        throw new HttpFailure(400, 'Registra el proveedor y, para el envío, quién autorizó.');
    }
    $controls = null;
    if ($type === 'SEGURIDAD') {
        if (!is_object($body['controls'])) { throw new HttpFailure(400, 'Completa los controles de seguridad.'); }
        $provided = get_object_vars($body['controls']);
        exactFields($provided, ASSET_CONTROLS);
        $controls = [];
        foreach (ASSET_CONTROLS as $key) {
            $controls[$key] = assetChoice($provided[$key], ASSET_CONTROL_STATES, 'Estado de control inválido.');
        }
    } elseif ($body['controls'] !== null) {
        throw new HttpFailure(400, 'Los controles se registran en una revisión de seguridad.');
    }
    return [
        'type'=>$type, 'date'=>assetDate($body['date']), 'outcome'=>$outcome, 'detail'=>$detail, 'evidence'=>$evidence,
        'vendor'=>$vendor, 'approvedBy'=>$approvedBy, 'controls'=>$controls,
        'assignmentId'=>EntityId::optional($body['assignmentId'])?->value,
        'version'=>$body['version'] === null ? null : dataVersion($body['version']),
    ];
}
