<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const LICENSE_MODES = ['PERSONA','EQUIPO','SITIO'];
const LICENSE_STATES = ['PENDIENTE','PROGRAMADA','VIGENTE','POR_VENCER','VENCIDA','CERRADA'];

function licenseToday(): string
{
    return (new \DateTimeImmutable('today',new \DateTimeZone('America/Mexico_City')))->format('Y-m-d');
}

function licenseId(mixed $value): ?string
{
    return $value === null ? null : EntityId::parse($value)->value;
}

function licensePeriodInput(mixed $value): array
{
    if (!$value instanceof \stdClass) { throw new HttpFailure(400,'Captura los datos del periodo.'); }
    $period = get_object_vars($value);
    exactFields($period,['term','start','end','seats','provider','reference']);
    $term = $period['term'] === null ? null : assetChoice($period['term'],['TEMPORAL','PERPETUA'],'Selecciona el tipo de vigencia.');
    $start = $period['start'] === null ? null : assetDate($period['start']);
    $end = $period['end'] === null ? null : assetDate($period['end']);
    if ($end !== null && $term === 'PERPETUA') { throw new HttpFailure(400,'La vigencia perpetua no lleva fecha de vencimiento.'); }
    if ($start !== null && $end !== null && $end < $start) { throw new HttpFailure(400,'El vencimiento debe ser posterior o igual al inicio.'); }
    $seats = $period['seats'];
    if ($seats !== null && (!is_int($seats) || $seats < 1 || $seats > 1000000)) {
        throw new HttpFailure(400,'Captura entre 1 y 1,000,000 cupos enteros.');
    }
    return ['term'=>$term,'start'=>$start,'end'=>$end,'seats'=>$seats,
        'provider'=>optionalText($period['provider'],160),'reference'=>optionalText($period['reference'],500)];
}

function licenseProfileInput(array $body, bool $editing): array
{
    exactFields($body,['code','name','edition','mode','managerId','areaId','coverage','owner','classification','notes','period','version']);
    $code = dataText($body['code'],50);
    if (!preg_match('/^[A-Za-z0-9._-]+$/D',$code)) { throw new HttpFailure(400,'Usa letras, números, puntos o guiones para el código.'); }
    if (!$editing && $body['version'] !== null) { throw new HttpFailure(400,'Versión inválida para el alta.'); }
    return [
        'code'=>$code,'name'=>dataText($body['name'],180),'edition'=>optionalText($body['edition'],120),
        'mode'=>$body['mode'] === null ? null : assetChoice($body['mode'],LICENSE_MODES,'Selecciona la modalidad.'),
        'managerId'=>licenseId($body['managerId']),'areaId'=>licenseId($body['areaId']),
        'coverage'=>optionalText($body['coverage'],250),'owner'=>optionalText($body['owner'],160),
        'classification'=>$body['classification'] === null ? null : assetChoice($body['classification'],ASSET_CLASSES,'Clasificación inválida.'),
        'notes'=>optionalText($body['notes'],1500,true),'period'=>licensePeriodInput($body['period']),
        'version'=>$editing ? dataVersion($body['version']) : null,
    ];
}

function licenseInstallationInput(array $body): array
{
    $devices = $body['equipmentIds'];
    if (!is_array($devices) || !array_is_list($devices) || count($devices) > 3) {
        throw new HttpFailure(400,'Una cuenta admite hasta tres equipos.');
    }
    $ids = array_map(static fn(mixed $id): string => EntityId::parse($id)->value,$devices);
    if (count(array_unique($ids)) !== count($ids)) { throw new HttpFailure(400,'Selecciona equipos distintos.'); }
    return ['account'=>dataText($body['account'],180),'equipmentIds'=>$ids];
}

function handleLicenses(string $method, string $path, array $query, array $body, LicenseRepository $repo, UserId $actor, string $requestId): array
{
    if ($path === '/assets/licenses') {
        if ($method === 'GET') { return [200,$repo->licensePage($query)]; }
        if ($method === 'POST') {
            queryFields($query,[]);
            return [201,$repo->saveLicense($actor,null,licenseProfileInput($body,false),$requestId)];
        }
    }
    if ($method === 'GET' && $path === '/assets/licenses/targets') { return [200,$repo->licenseTargets($query)]; }
    if ($method === 'GET' && preg_match('#^/assets/licenses/([1-9][0-9]{0,19})/assignments$#D',$path,$match)) {
        return [200,$repo->licenseAssignments(new EntityId($match[1]),$query)];
    }
    if (preg_match('#^/assets/licenses/([1-9][0-9]{0,19})/assignments/([1-9][0-9]{0,19})/installations$#D',$path,$match)
        && $method === 'PATCH') {
        queryFields($query,[]);
        exactFields($body,['account','equipmentIds','version']);
        return [200,$repo->updateLicenseInstallation($actor,new EntityId($match[1]),new EntityId($match[2]),
            dataVersion($body['version']),licenseInstallationInput($body),$requestId)];
    }
    if (preg_match('#^/assets/licenses/([1-9][0-9]{0,19})(?:/(assign|renew|close|assignments/([1-9][0-9]{0,19})/release))?$#D',$path,$match)) {
        queryFields($query,[]);
        $license = new EntityId($match[1]);
        $action = $match[2] ?? '';
        if ($action === '' && $method === 'GET') { return [200,$repo->licenseDetail($license)]; }
        if ($action === '' && $method === 'PATCH') {
            return [200,$repo->saveLicense($actor,$license,licenseProfileInput($body,true),$requestId)];
        }
        if ($method === 'POST' && $action !== '') {
            if ($action === 'assign') {
                $hasInstallation = array_key_exists('account',$body) || array_key_exists('equipmentIds',$body);
                exactFields($body,['targetId','mode','reference',...($hasInstallation ? ['account','equipmentIds'] : [])]);
                $mode = assetChoice($body['mode'],['PERSONA','EQUIPO'],'Selecciona el tipo de destino.');
                return [201,$repo->assignLicense($actor,$license,EntityId::parse($body['targetId']),$mode,dataText($body['reference'],500),
                    $requestId,$hasInstallation ? licenseInstallationInput($body) : null)];
            }
            if ($action === 'renew') {
                exactFields($body,['version','period']);
                return [200,$repo->renewLicense($actor,$license,dataVersion($body['version']),licensePeriodInput($body['period']),$requestId)];
            }
            if ($action === 'close') {
                exactFields($body,['version','reference','reason']);
                return [200,$repo->closeLicense($actor,$license,dataVersion($body['version']),dataText($body['reason'],220),dataText($body['reference'],500),$requestId)];
            }
            exactFields($body,['reference']);
            return [200,$repo->releaseLicense($actor,$license,new EntityId($match[3]),dataText($body['reference'],500),$requestId)];
        }
    }
    throw new HttpFailure(404,'Recurso de licencias no encontrado.');
}
