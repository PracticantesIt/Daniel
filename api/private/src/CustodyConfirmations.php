<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const CUSTODY_ACCEPTANCE = 'Leí el resguardo y confirmo que recibí el equipo y los accesorios descritos.';

trait ManagesCustodyConfirmations
{
    private ?bool $confirmationSchema = null;

    private function hasCustodyConfirmations(): bool
    {
        return $this->confirmationSchema ??= (bool)$this->query("SELECT 1 FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='resguardo_confirmaciones'")->fetchColumn();
    }

    private function requireCustodyConfirmations(): void
    {
        $this->requireCustodyArchive();
        if (!$this->hasCustodyConfirmations()) { throw new HttpFailure(503,'La confirmación por enlace aún no está habilitada en esta base.'); }
    }

    private function confirmationDocument(EntityId $document): array
    {
        $this->requireCustodyConfirmations();
        $row = $this->query('SELECT id,equipo_id,modelo_texto,fecha,datos_equipo,pdf_sha256 FROM resguardos WHERE id=?',[$document->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Resguardo no encontrado.'); }
        return $row;
    }

    public function custodyConfirmations(EntityId $document): array
    {
        $row = $this->confirmationDocument($document);
        $snapshot = json_decode($row['datos_equipo'] ?? '{}',true,16,JSON_THROW_ON_ERROR) ?? [];
        $stored = array_column($snapshot['signers'] ?? [],null,'assignmentId');
        $payroll = $this->responsiblePayroll('r');
        $rows = $this->query("SELECT a.id,r.nombre,ar.nombre AS area, (a.vigente=1 AND r.activo=1) AS elegible,$payroll AS nomina,
            c.nombre AS nombre_confirmacion,c.area AS area_confirmacion,c.confirmada_en,c.vence_en,c.revocada_en,c.verificacion,c.texto_aceptacion,
            (c.vence_en <= UTC_TIMESTAMP(6)) AS vencida
            FROM resguardo_asignaciones l JOIN asignaciones a ON a.id=l.asignacion_id AND a.equipo_id=?
            JOIN responsables r ON r.id=a.responsable_id JOIN areas ar ON ar.id=a.area_id
            LEFT JOIN resguardo_confirmaciones c ON c.resguardo_id=l.resguardo_id AND c.asignacion_id=l.asignacion_id
            WHERE l.resguardo_id=? ORDER BY a.id",[(string)$row['equipo_id'],$document->value])->fetchAll();
        $people = array_map(static function (array $person) use ($snapshot,$stored,$rows): array {
            $id = (string)$person['id'];
            $individual = count($rows)===1 ? $snapshot : [];
            $name = $stored[$id]['name'] ?? $individual['recipient'] ?? '';
            $name = $person['nombre_confirmacion'] ?? ($name !== '' ? $name : $person['nombre']);
            $area = $person['area_confirmacion'] ?? $stored[$id]['area'] ?? $individual['jobTitle'] ?? $person['area'];
            $status = match (true) {
                $person['confirmada_en'] !== null=>'CONFIRMADA', $person['revocada_en'] !== null=>'REVOCADA',
                (bool)$person['vencida']=>'VENCIDA', $person['vence_en'] !== null=>'PENDIENTE', default=>'SIN_ENLACE',
            };
            return ['assignmentId'=>$id,'name'=>$name,'area'=>$area,'active'=>(bool)$person['elegible'],
                'requiresPayroll'=>$person['nomina'] !== null,'status'=>$status,'expiresAt'=>$person['vence_en'],
                'confirmedAt'=>$person['confirmada_en'],'verification'=>$person['verificacion'],'acceptance'=>$person['texto_aceptacion']];
        },$rows);
        $complete = $people !== [] && !array_filter($people,static fn(array $person): bool=>$person['status']!=='CONFIRMADA');
        return ['documentId'=>$document->value,'equipmentId'=>(string)$row['equipo_id'],'model'=>$row['modelo_texto'],
            'date'=>$row['fecha'],'originalHash'=>$row['pdf_sha256'] === null ? null : bin2hex($row['pdf_sha256']),
            'acceptance'=>CUSTODY_ACCEPTANCE,'complete'=>$complete,'people'=>$people];
    }

    public function issueCustodyLink(UserId $actor, EntityId $document, EntityId $assignment, bool $revoke, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$document,$assignment,$revoke,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $context = $this->custodyConfirmations($document);
            $person = array_column($context['people'],null,'assignmentId')[$assignment->value] ?? null;
            if ($person === null) { throw new HttpFailure(404,'Responsable no vinculado al resguardo.'); }
            if ($person['status']==='CONFIRMADA') { throw new HttpFailure(409,'La persona ya confirmó el resguardo.'); }
            if ($revoke) {
                $changed = $this->query('UPDATE resguardo_confirmaciones SET revocada_en=UTC_TIMESTAMP(6)
                    WHERE resguardo_id=? AND asignacion_id=? AND confirmada_en IS NULL AND revocada_en IS NULL',
                    [$document->value,$assignment->value])->rowCount();
                if ($changed) { $this->changeAudit('RESGUARDO_ENLACE_REVOCADO','resguardos',$document->value,$actor,null,
                    ['assignmentId'=>$assignment->value],$requestId,$context['equipmentId']); }
                return ['revoked'=>true];
            }
            if (!$person['active'] || $context['originalHash'] === null) {
                throw new HttpFailure(409,'Prepara el PDF y verifica que la asignación siga vigente.');
            }
            $token = base64url(random_bytes(32));
            $this->query('INSERT INTO resguardo_confirmaciones
                (resguardo_id,asignacion_id,token_sha256,documento_sha256,nombre,area,texto_aceptacion,solicitado_por,vence_en)
                VALUES (?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 7 DAY))
                ON DUPLICATE KEY UPDATE token_sha256=VALUES(token_sha256),documento_sha256=VALUES(documento_sha256),
                nombre=VALUES(nombre),area=VALUES(area),texto_aceptacion=VALUES(texto_aceptacion),solicitado_por=VALUES(solicitado_por),
                solicitada_en=UTC_TIMESTAMP(6),vence_en=VALUES(vence_en),revocada_en=NULL',
                [$document->value,$assignment->value,hash('sha256',$token,true),hex2bin($context['originalHash']),
                    $person['name'],$person['area'] ?: null,$context['acceptance'],$actor->value]);
            $this->changeAudit('RESGUARDO_ENLACE_GENERADO','resguardos',$document->value,$actor,null,
                ['assignmentId'=>$assignment->value],$requestId,$context['equipmentId']);
            return ['token'=>$token,'requiresPayroll'=>$person['requiresPayroll']];
        });
    }

    private function custodyLinkRow(string $token, bool $lock = false): array
    {
        $this->requireCustodyConfirmations();
        $payroll = $this->responsiblePayroll('r');
        $row = $this->query("SELECT c.*,d.modelo_texto,d.fecha,d.equipo_id,d.pdf_sha256,a.responsable_id,a.vigente,r.activo,$payroll AS nomina,
            (c.vence_en <= UTC_TIMESTAMP(6)) AS vencida
            FROM resguardo_confirmaciones c JOIN resguardos d ON d.id=c.resguardo_id
            JOIN asignaciones a ON a.id=c.asignacion_id AND a.equipo_id=d.equipo_id
            JOIN responsables r ON r.id=a.responsable_id WHERE c.token_sha256=?".($lock ? ' FOR UPDATE' : ''),
            [hash('sha256',$token,true)])->fetch();
        if (!$row || $row['revocada_en'] !== null || (bool)$row['vencida']
            || ($row['confirmada_en'] === null && ($row['vigente'] === null || !$row['activo']))
            || $row['pdf_sha256'] === null || !hash_equals($row['documento_sha256'],$row['pdf_sha256'])) {
            throw new HttpFailure(404,'Este enlace no está disponible. Solicita un enlace vigente a TI.');
        }
        return $row;
    }

    private function verifyLinkPayroll(array $row, ?string $payroll): void
    {
        if ($row['nomina'] !== null && ($payroll === null || !hash_equals($row['nomina'],$payroll))) {
            throw new HttpFailure(403,'Revisa que tu nómina coincida con la registrada en TI.');
        }
    }

    public function openCustodyLink(string $token, ?string $payroll, bool $pdf): array|DocumentDownload
    {
        $row = $this->custodyLinkRow($token);
        $this->verifyLinkPayroll($row,$payroll);
        if ($row['confirmada_en'] !== null) {
            if ($pdf) { throw new HttpFailure(409,'La confirmación ya quedó registrada.'); }
            return ['confirmed'=>true];
        }
        if ($pdf) { return $this->custodyPdf(new EntityId((string)$row['resguardo_id'])); }
        return ['confirmed'=>false,'name'=>$row['nombre'],'model'=>$row['modelo_texto'],'date'=>$row['fecha'],
            'hash'=>bin2hex($row['documento_sha256']),'acceptance'=>$row['texto_aceptacion']];
    }

    public function acceptCustodyLink(string $token, ?string $payroll, string $hash, string $requestId): array
    {
        return $this->transaction(function () use ($token,$payroll,$hash,$requestId): array {
            $this->lockInventory();
            $row = $this->custodyLinkRow($token,true);
            $this->verifyLinkPayroll($row,$payroll);
            if (!hash_equals(bin2hex($row['documento_sha256']),$hash)) {
                throw new HttpFailure(409,'Vuelve a abrir el resguardo para confirmar su contenido.');
            }
            if ($row['confirmada_en'] === null) {
                $verification = $row['nomina'] === null ? 'ENLACE' : 'ENLACE_NOMINA';
                $changed = $this->query('UPDATE resguardo_confirmaciones SET confirmada_en=UTC_TIMESTAMP(6),verificacion=?
                    WHERE resguardo_id=? AND asignacion_id=? AND confirmada_en IS NULL AND vence_en>UTC_TIMESTAMP(6)',
                    [$verification,(string)$row['resguardo_id'],(string)$row['asignacion_id']])->rowCount();
                if (!$changed) { throw new HttpFailure(404,'Este enlace ha vencido. Solicita un enlace vigente a TI.'); }
                $this->changeAudit('RESGUARDO_CONFIRMADO_POR_ENLACE','resguardos',(string)$row['resguardo_id'],null,null,
                    ['assignmentId'=>(string)$row['asignacion_id'],'responsibleId'=>(string)$row['responsable_id'],
                        'custodian'=>$row['nombre'],'areaName'=>$row['area'],
                        'verification'=>$verification,'sha256'=>$hash],$requestId,(string)$row['equipo_id']);
            }
            return ['confirmed'=>true];
        });
    }
}

function handleCustodyLink(string $path, array $body, AssetRepository $repo, string $requestId): array|DocumentDownload
{
    $confirm = $path === '/confirmaciones/aceptar';
    exactFields($body,$confirm ? ['token','payroll','hash','accepted'] : ['token','payroll']);
    $token = $body['token'];
    if (!is_string($token) || !preg_match('/^[A-Za-z0-9_-]{43}$/D',$token)) {
        throw new HttpFailure(404,'Este enlace no está disponible. Solicita un enlace vigente a TI.');
    }
    $payroll = optionalText($body['payroll'],24);
    if ($confirm) {
        if ($body['accepted'] !== true || !is_string($body['hash']) || !preg_match('/^[a-f0-9]{64}$/D',$body['hash'])) {
            throw new HttpFailure(400,'Revisa el resguardo y confirma que recibiste el equipo.');
        }
        return $repo->acceptCustodyLink($token,$payroll,$body['hash'],$requestId);
    }
    return $repo->openCustodyLink($token,$payroll,$path==='/confirmaciones/documento');
}
