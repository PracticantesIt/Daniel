<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/CustodyMail.php';

trait SendsReturnSignatureMail
{
    private ?bool $returnSignatureMailSchema = null;

    private function hasReturnSignatureMailSchema(): bool
    {
        return $this->returnSignatureMailSchema ??= (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='responsables' AND COLUMN_NAME='correo')
                OR (TABLE_NAME='actas_devolucion_correos' AND COLUMN_NAME='token_sha256'))")->fetchColumn() === 2;
    }

    private function returnSignatureMailStatus(array $document): array
    {
        $email = $this->query('SELECT correo FROM responsables WHERE id=? AND activo=1',[(string)$document['responsable_id']])->fetchColumn();
        $sent = $this->query("SELECT destinatario,enviado_en FROM actas_devolucion_correos
            WHERE acta_id=? AND token_base_sha256=? AND revocado_en IS NULL AND estado='ENVIADO' ORDER BY id DESC LIMIT 1",
            [(string)$document['id'],$document['token_sha256']])->fetch();
        return ['email'=>$email ?: null,'sentTo'=>$sent['destinatario'] ?? null,'sentAt'=>$sent['enviado_en'] ?? null];
    }

    public function emailReturnSignature(UserId $actor, EntityId $document, ?string $address, callable $deliver, string $requestId): array
    {
        if (!$this->hasReturnSignatureSchema() || !$this->hasReturnSignatureMailSchema()) {
            throw new HttpFailure(503,'El envío de actas por correo aún no está habilitado en esta base.');
        }
        $delivery = $this->transaction(function () use ($actor,$document,$address): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $payroll = $this->responsiblePayroll('r');
            $act = $this->query("SELECT f.token_sha256,f.nombre,f.vence_en,r.correo,$payroll AS nomina
                FROM actas_devolucion_firmas f JOIN responsables r ON r.id=f.responsable_id AND r.activo=1
                WHERE f.id=? AND f.firmada_en IS NULL AND f.vence_en>UTC_TIMESTAMP(6) FOR UPDATE",[$document->value])->fetch();
            $records = $act ? $this->returnSignatureContexts($this->returnSignatureVersions($document->value),true,false) : null;
            if (!$records) { throw new HttpFailure(409,'El acta ya no tiene un enlace vigente para enviar. Actualiza el estado de la firma.'); }
            $email = custodyMailAddress($address ?? $act['correo']);
            $previous = $this->query('SELECT destinatario,estado,enviado_en,(solicitado_en>UTC_TIMESTAMP(6)-INTERVAL 40 SECOND) AS reciente
                FROM actas_devolucion_correos WHERE acta_id=? AND token_base_sha256=? AND revocado_en IS NULL
                ORDER BY id DESC LIMIT 1',[$document->value,$act['token_sha256']])->fetch();
            if ($previous && $previous['reciente']) {
                if ($previous['estado']==='ENVIANDO') { throw new HttpFailure(409,'Ya hay un envío en curso para esta acta.'); }
                if ($previous['estado']==='ENVIADO' && $previous['destinatario']===$email) {
                    return ['email'=>$email,'sentAt'=>$previous['enviado_en']];
                }
            }
            $token = base64url(random_bytes(32));
            $this->query('INSERT INTO actas_devolucion_correos(acta_id,token_sha256,token_base_sha256,destinatario,enviado_por)
                VALUES (?,?,?,?,?)',[$document->value,hash('sha256',$token,true),$act['token_sha256'],$email,$actor->value]);
            return ['id'=>(string)$this->connection()->lastInsertId(),'email'=>$email,'previousEmail'=>$act['correo'],
                'token'=>$token,'rootHash'=>$act['token_sha256'],'expiresAt'=>$act['vence_en'],'name'=>$act['nombre'],
                'requiresPayroll'=>$act['nomina']!==null,'assignments'=>$records];
        });
        if (isset($delivery['sentAt'])) { return $delivery; }
        try {
            $deliver($delivery);
        } catch (\Throwable $failure) {
            $this->query("UPDATE actas_devolucion_correos SET estado='ERROR' WHERE id=? AND estado='ENVIANDO'",[$delivery['id']]);
            throw $failure;
        }
        return $this->transaction(function () use ($actor,$document,$delivery,$requestId): array {
            $this->lockInventory();
            $this->query("UPDATE actas_devolucion_correos SET estado='ENVIADO',enviado_en=UTC_TIMESTAMP(6) WHERE id=?",[$delivery['id']]);
            $params = [$document->value,$delivery['rootHash']];
            $latest = $this->query("SELECT id,destinatario FROM actas_devolucion_correos WHERE acta_id=? AND token_base_sha256=?
                AND estado='ENVIADO' AND revocado_en IS NULL ORDER BY id DESC LIMIT 1",$params)->fetch();
            $this->query('UPDATE actas_devolucion_correos SET revocado_en=UTC_TIMESTAMP(6)
                WHERE acta_id=? AND token_base_sha256=? AND id<? AND destinatario<>? AND revocado_en IS NULL',
                [...$params,(string)$latest['id'],$latest['destinatario']]);
            if ((string)$latest['id']===$delivery['id']) {
                $this->query('UPDATE responsables r JOIN actas_devolucion_firmas f ON f.responsable_id=r.id
                    SET r.correo=? WHERE f.id=? AND f.token_sha256=? AND r.correo <=> ?',
                    [$delivery['email'],$document->value,$delivery['rootHash'],$delivery['previousEmail']]);
            }
            foreach ($delivery['assignments'] as $context) {
                $this->changeAudit('ACTA_DEVOLUCION_ENLACE_ENVIADO','actas_devolucion_firmas',$document->value,$actor,null,
                    ['assignmentId'=>$context['assignmentId'],'responsibleId'=>$context['responsibleId'],'custodian'=>$context['responsible'],
                        'areaName'=>$context['area']],$requestId,$context['equipmentId']);
            }
            $sentAt = $this->query('SELECT enviado_en FROM actas_devolucion_correos WHERE id=?',[$delivery['id']])->fetchColumn();
            return ['email'=>$delivery['email'],'sentAt'=>$sentAt];
        });
    }
}
