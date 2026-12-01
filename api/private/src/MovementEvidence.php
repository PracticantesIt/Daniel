<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

function movementEvidencePath(string $path): bool
{
    return (bool)preg_match('#^/assets/movements/[1-9][0-9]{0,19}/attachment$#D',$path);
}

interface MovementEvidenceRepository
{
    public function movementEvidence(EntityId $movement, bool $download): array|DocumentDownload;
    public function uploadMovementEvidence(UserId $actor, EntityId $movement, string $bytes, string $requestId): array;
}

trait StoresMovementEvidence
{
    private function movementEvidenceOrigin(): string
    {
        return ' FROM activos_movimientos m LEFT JOIN activos_devoluciones cierre ON cierre.movimiento_id=m.id
            LEFT JOIN activos_movimientos_evidencias e ON e.movimiento_id=COALESCE(
                CAST(JSON_VALUE(cierre.recepcion,\'$.attachmentMovementId\') AS UNSIGNED),m.id)';
    }

    private function movementEvidenceHash(EntityId $movement): string|false
    {
        return $this->query('SELECT e.sha256'.$this->movementEvidenceOrigin().' WHERE m.id=?',[$movement->value])->fetchColumn() ?? false;
    }

    private function requireMovementEvidenceSchema(): void
    {
        if (!$this->query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME='activos_movimientos_evidencias'")->fetchColumn()) {
            throw new HttpFailure(503,'La carga de PDF requiere la migración 014_evidencias_movimientos.sql.');
        }
    }

    public function movementEvidence(EntityId $movement, bool $download): array|DocumentDownload
    {
        $this->requireMovementEvidenceSchema();
        $columns = $download ? 'm.id,e.sha256,e.tamano,e.archivo' : 'm.id,e.tamano';
        $row = $this->query("SELECT $columns".$this->movementEvidenceOrigin().' WHERE m.id=?',[$movement->value])->fetch();
        if (!$row || ($download && $row['tamano'] === null)) { throw new HttpFailure(404,'Evidencia no encontrada.'); }
        if (!$download) { return ['attached'=>$row['tamano'] !== null]; }
        if (strlen($row['archivo']) !== (int)$row['tamano']
            || !hash_equals($row['sha256'],hash('sha256',$row['archivo'],true))) {
            throw new HttpFailure(503,'El archivo de evidencia no está disponible.');
        }
        return new DocumentDownload($row['archivo'],'evidencia-movimiento-'.$movement->value.'.pdf',null,SIGNED_PDF_MIME);
    }

    public function uploadMovementEvidence(UserId $actor, EntityId $movement, string $bytes, string $requestId): array
    {
        $this->requireMovementEvidenceSchema();
        validEvidencePdf($bytes);
        $hash = hash('sha256',$bytes,true);
        return $this->transaction(function () use ($actor,$movement,$bytes,$hash,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $row = $this->query('SELECT c.equipo_id FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                WHERE m.id=? FOR UPDATE',[$movement->value])->fetch();
            if (!$row) { throw new HttpFailure(404,'Movimiento no encontrado.'); }
            $existing = $this->movementEvidenceHash($movement);
            if ($existing !== false) {
                if (hash_equals($existing,$hash)) { return ['attached'=>true]; }
                throw new HttpFailure(409,'El movimiento ya tiene un PDF archivado.');
            }
            $this->archiveMovementEvidence($actor,$movement,$bytes,$row['equipo_id'] === null ? null : (string)$row['equipo_id'],$requestId);
            return ['attached'=>true];
        });
    }

    private function archiveMovementEvidence(UserId $actor, EntityId $movement, string $bytes, ?string $equipment, string $requestId): void
    {
        $hash = hash('sha256',$bytes,true);
        $this->query('INSERT INTO activos_movimientos_evidencias(movimiento_id,sha256,tamano,archivo,cargado_por) VALUES (?,?,?,?,?)',
            [$movement->value,$hash,strlen($bytes),$bytes,$actor->value]);
        $this->changeAudit('EVIDENCIA_MOVIMIENTO_CARGADA','activos_movimientos',$movement->value,$actor,null,
            ['bytes'=>strlen($bytes),'sha256'=>bin2hex($hash)],$requestId,$equipment);
    }
}
