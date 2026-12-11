<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/ReturnSignatureMail.php';

const RETURN_ACCEPTANCE = 'Leí el acta de devolución y confirmo la entrega de los equipos y accesorios según lo descrito en el documento.';

interface ReturnSignatureRepository
{
    public function returnSignature(EntityId $assignment): array;
    public function issueReturnSignature(UserId $actor, EntityId $assignment, array $versions, string $pdf, string $requestId): array;
    public function emailReturnSignature(UserId $actor, EntityId $document, ?string $address, callable $deliver, string $requestId): array;
    public function returnSignaturePdf(EntityId $id): DocumentDownload;
    public function openReturnSignatureLink(string $token, ?string $payroll, bool $pdf): array|DocumentDownload;
    public function acceptReturnSignatureLink(string $token, ?string $payroll, string $hash, string $requestId): array;
}

trait ManagesReturnSignatures
{
    use SendsReturnSignatureMail;

    private ?bool $returnSignatureSchema = null;

    private function hasReturnSignatureSchema(): bool
    {
        return $this->returnSignatureSchema ??= (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('actas_devolucion_firmas','actas_devolucion_firma_asignaciones')")->fetchColumn() === 2;
    }

    private function returnSignatureVersions(string $id): array
    {
        return $this->query('SELECT asignacion_id,version FROM actas_devolucion_firma_asignaciones WHERE acta_id=?',
            [$id])->fetchAll(\PDO::FETCH_KEY_PAIR);
    }

    private function returnSignatureContexts(array $versions, bool $lock, bool $closedAllowed): ?array
    {
        $ids = array_map('strval',array_keys($versions));
        sort($ids,SORT_STRING);
        $records = [];
        $person = null;
        foreach ($ids as $id) {
            $assignment = new EntityId($id);
            $context = $this->returnAssignment($assignment,$lock);
            $draft = $this->loadReturnDraft($assignment,$lock);
            $person ??= $context['responsibleId'];
            if (!$draft || $draft['version'] !== $versions[$id] || $context['responsibleId'] !== $person
                || ($draft['checklist']['group'] ?? [$id]) !== $ids || !$draft['printed'] || !$draft['checklist']['handover']) {
                return null;
            }
            if ($draft['movementId'] !== null) {
                if (!$closedAllowed) { return null; }
            } elseif (!$context['active'] || $context['retired'] || $draft['checklist']['equipmentVersion'] !== $context['equipmentVersion']) {
                return null;
            }
            $records[$id] = $context + ['draft'=>$draft];
        }
        return $records ?: null;
    }

    private function returnSignatureRecord(array $row): array
    {
        return ['id'=>(string)$row['id'],'name'=>$row['nombre'],'area'=>$row['area'],'model'=>$row['equipos'],
            'date'=>$row['fecha'],'originalHash'=>bin2hex($row['pdf_sha256']),'expiresAt'=>$row['vence_en'],
            'expired'=>(bool)$row['vencida'],'confirmedAt'=>$row['firmada_en'],'verification'=>$row['verificacion'],
            'acceptance'=>$row['texto_aceptacion']];
    }

    public function returnSignature(EntityId $assignment): array
    {
        if (!$this->hasReturnSignatureSchema()) { return ['enabled'=>false,'mailSchema'=>false,'signature'=>null]; }
        $mailSchema = $this->hasReturnSignatureMailSchema();
        return $this->transaction(function () use ($assignment,$mailSchema): array {
            $row = $this->query('SELECT f.id,f.responsable_id,f.token_sha256,f.nombre,f.area,f.equipos,f.fecha,f.pdf_sha256,
                f.vence_en,f.firmada_en,f.verificacion,f.texto_aceptacion,(f.vence_en <= UTC_TIMESTAMP(6)) AS vencida
                FROM actas_devolucion_firma_asignaciones a JOIN actas_devolucion_firmas f ON f.id=a.acta_id
                WHERE a.asignacion_id=? ORDER BY f.id DESC LIMIT 1',[$assignment->value])->fetch();
            $signature = null;
            if ($row && $this->returnSignatureContexts($this->returnSignatureVersions((string)$row['id']),false,$row['firmada_en']!==null)) {
                $signature = $this->returnSignatureRecord($row);
                if ($mailSchema) { $signature += $this->returnSignatureMailStatus($row); }
            }
            return ['enabled'=>true,'mailSchema'=>$mailSchema,'signature'=>$signature];
        });
    }

    public function issueReturnSignature(UserId $actor, EntityId $assignment, array $versions, string $pdf, string $requestId): array
    {
        if (!$this->hasReturnSignatureSchema()) { throw new HttpFailure(503,'La firma de actas por enlace aún no está habilitada en esta base.'); }
        validEvidencePdf($pdf);
        if (!isset($versions[$assignment->value])) { throw new HttpFailure(400,'La asignación no pertenece al acta.'); }
        ksort($versions,SORT_STRING);
        return $this->transaction(function () use ($actor,$versions,$pdf,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $records = $this->returnSignatureContexts($versions,true,false);
            if (!$records) { throw new HttpFailure(409,'El acta cambió. Revisa el checklist y vuelve a generarla.'); }
            $first = reset($records);
            $person = $first['responsibleId'];
            $payroll = $this->responsiblePayroll('r');
            $contact = $this->query("SELECT $payroll AS nomina FROM responsables r WHERE r.id=? AND r.activo=1",[$person])->fetch();
            if (!$contact) { throw new HttpFailure(409,'El responsable del acta ya no está activo.'); }
            $revision = hash('sha256',json_encode([$person,$versions],JSON_THROW_ON_ERROR),true);
            $saved = $this->query('SELECT id,firmada_en FROM actas_devolucion_firmas WHERE revision_sha256=?',[$revision])->fetch();
            if ($saved && $saved['firmada_en'] !== null) { throw new HttpFailure(409,'El responsable ya firmó esta versión del acta.'); }
            $token = base64url(random_bytes(32));
            $digest = hash('sha256',$token,true);
            if ($saved) {
                $id = (string)$saved['id'];
                $this->query('UPDATE actas_devolucion_firmas SET token_sha256=?,solicitado_por=?,solicitada_en=UTC_TIMESTAMP(6),
                    vence_en=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 7 DAY) WHERE id=?',[$digest,$actor->value,$id]);
            } else {
                $checklist = $first['draft']['checklist'];
                $models = count($records) === 1 ? $checklist['model'] : count($records).' equipos';
                $this->query('INSERT INTO actas_devolucion_firmas
                    (responsable_id,solicitado_por,revision_sha256,token_sha256,pdf_sha256,pdf,nombre,area,equipos,fecha,texto_aceptacion,vence_en)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 7 DAY))',
                    [$person,$actor->value,$revision,$digest,hash('sha256',$pdf,true),$pdf,$checklist['responsible'],
                        $checklist['deliveredArea'] ?? $checklist['area'],$models,$checklist['date'],RETURN_ACCEPTANCE]);
                $id = (string)$this->connection()->lastInsertId();
                foreach ($versions as $member=>$version) {
                    $this->query('INSERT INTO actas_devolucion_firma_asignaciones(acta_id,asignacion_id,version) VALUES (?,?,?)',
                        [$id,(string)$member,$version]);
                }
            }
            foreach ($records as $context) {
                $this->changeAudit('ACTA_DEVOLUCION_ENLACE_GENERADO','actas_devolucion_firmas',$id,$actor,null,
                    ['assignmentId'=>$context['assignmentId'],'responsibleId'=>$person,'custodian'=>$context['responsible'],'areaName'=>$context['area']],
                    $requestId,$context['equipmentId']);
            }
            $expires = $this->query('SELECT vence_en FROM actas_devolucion_firmas WHERE id=?',[$id])->fetchColumn();
            return ['id'=>$id,'token'=>$token,'requiresPayroll'=>$contact['nomina']!==null,'expiresAt'=>$expires];
        });
    }

    public function returnSignaturePdf(EntityId $id): DocumentDownload
    {
        if (!$this->hasReturnSignatureSchema()) { throw new HttpFailure(404,'Acta no disponible.'); }
        $document = $this->query('SELECT pdf,pdf_sha256 FROM actas_devolucion_firmas WHERE id=?',[$id->value])->fetch();
        if (!$document || !hash_equals($document['pdf_sha256'],hash('sha256',$document['pdf'],true))) {
            throw new HttpFailure(404,'El PDF original del acta no está disponible.');
        }
        return new DocumentDownload($document['pdf'],'acta-devolucion-'.$id->value.'.pdf',contentType:SIGNED_PDF_MIME,inline:true);
    }

    private function returnSignatureLinkRow(string $token, bool $lock): array
    {
        if (!$this->hasReturnSignatureSchema()) { throw new HttpFailure(404,'Enlace no disponible.'); }
        $digest = hash('sha256',$token,true);
        $alias = $this->hasReturnSignatureMailSchema() ? $this->query("SELECT acta_id,token_base_sha256
            FROM actas_devolucion_correos WHERE token_sha256=? AND revocado_en IS NULL AND estado<>'ERROR'",[$digest])->fetch() : false;
        $filter = $alias ? 'f.id=? AND f.token_sha256=?' : 'f.token_sha256=?';
        $params = $alias ? [(string)$alias['acta_id'],$alias['token_base_sha256']] : [$digest];
        $payroll = $this->responsiblePayroll('r');
        $row = $this->query("SELECT f.id,f.pdf_sha256,f.nombre,f.equipos,f.fecha,f.texto_aceptacion,f.firmada_en,$payroll AS nomina
            FROM actas_devolucion_firmas f JOIN responsables r ON r.id=f.responsable_id AND r.activo=1
            WHERE $filter AND f.vence_en>UTC_TIMESTAMP(6)".($lock ? ' FOR UPDATE' : ''),$params)->fetch();
        if (!$row) { throw new HttpFailure(404,'El enlace del acta no está disponible. Solicita uno vigente a TI.'); }
        return $row;
    }

    public function openReturnSignatureLink(string $token, ?string $payroll, bool $pdf): array|DocumentDownload
    {
        return $this->transaction(function () use ($token,$payroll,$pdf): array|DocumentDownload {
            $row = $this->returnSignatureLinkRow($token,false);
            verifyConfirmationPayroll($row['nomina'],$payroll);
            if ($row['firmada_en'] !== null) {
                if ($pdf) { throw new HttpFailure(409,'La firma ya quedó registrada.'); }
                return ['confirmed'=>true];
            }
            if (!$this->returnSignatureContexts($this->returnSignatureVersions((string)$row['id']),false,false)) {
                throw new HttpFailure(409,'El acta cambió. Solicita a TI un enlace actualizado.');
            }
            if ($pdf) { return $this->returnSignaturePdf(new EntityId((string)$row['id'])); }
            return ['confirmed'=>false,'name'=>$row['nombre'],'model'=>$row['equipos'],'date'=>$row['fecha'],
                'hash'=>bin2hex($row['pdf_sha256']),'acceptance'=>$row['texto_aceptacion']];
        });
    }

    public function acceptReturnSignatureLink(string $token, ?string $payroll, string $hash, string $requestId): array
    {
        return $this->transaction(function () use ($token,$payroll,$hash,$requestId): array {
            $this->lockInventory();
            $row = $this->returnSignatureLinkRow($token,true);
            verifyConfirmationPayroll($row['nomina'],$payroll);
            if (!hash_equals(bin2hex($row['pdf_sha256']),$hash)) { throw new HttpFailure(409,'Vuelve a abrir el acta para revisar su contenido.'); }
            if ($row['firmada_en'] !== null) { return ['confirmed'=>true]; }
            $id = (string)$row['id'];
            $records = $this->returnSignatureContexts($this->returnSignatureVersions($id),true,false);
            if (!$records) { throw new HttpFailure(409,'El acta cambió. Solicita a TI un enlace actualizado.'); }
            $verification = $row['nomina'] === null ? 'ENLACE' : 'ENLACE_NOMINA';
            if (!$this->query('UPDATE actas_devolucion_firmas SET firmada_en=UTC_TIMESTAMP(6),verificacion=?
                WHERE id=? AND firmada_en IS NULL AND vence_en>UTC_TIMESTAMP(6)',[$verification,$id])->rowCount()) {
                throw new HttpFailure(404,'El enlace del acta venció. Solicita uno vigente a TI.');
            }
            foreach ($records as $context) {
                $this->changeAudit('ACTA_DEVOLUCION_FIRMADA','actas_devolucion_firmas',$id,null,null,
                    ['assignmentId'=>$context['assignmentId'],'responsibleId'=>$context['responsibleId'],'custodian'=>$row['nombre'],'areaName'=>$context['area'],
                        'verification'=>$verification,'sha256'=>$hash],$requestId,$context['equipmentId']);
            }
            return ['confirmed'=>true];
        });
    }
}

function returnSignatureRoute(string $path, ?array &$route): bool
{
    return (bool)preg_match('#^/assets/actas-firma/(?:asignacion/([1-9][0-9]{0,19})|([1-9][0-9]{0,19})/pdf)$#D',$path,$route);
}

function handleReturnSignature(string $method, array $route, array $body, ?string $pdf, ReturnSignatureRepository $repo,
    UserId $actor, string $requestId): array
{
    if ($method==='GET') {
        return [200,isset($route[2]) ? $repo->returnSignaturePdf(new EntityId($route[2]))
            : $repo->returnSignature(new EntityId($route[1]))];
    }
    if ($method!=='POST' || isset($route[2])) { throw new HttpFailure(405,'Método no permitido.'); }
    if ($pdf===null) { throw new HttpFailure(415,'Genera el PDF del acta para preparar el enlace.'); }
    exactFields($body,['items']);
    try { $items = is_string($body['items']) ? json_decode($body['items'],false,8,JSON_THROW_ON_ERROR) : null; }
    catch (\JsonException) { $items = null; }
    if (!is_array($items) || !array_is_list($items) || !$items) { throw new HttpFailure(400,'Selecciona los equipos del acta.'); }
    $versions = [];
    foreach ($items as $item) {
        if (!$item instanceof \stdClass) { throw new HttpFailure(400,'Equipo del acta inválido.'); }
        $entry = get_object_vars($item);
        exactFields($entry,['assignmentId','version']);
        $id = EntityId::parse($entry['assignmentId'])->value;
        if (isset($versions[$id])) { throw new HttpFailure(400,'El equipo ya está seleccionado.'); }
        $versions[$id] = dataVersion($entry['version']);
    }
    return [201,$repo->issueReturnSignature($actor,new EntityId($route[1]),$versions,$pdf,$requestId)];
}
