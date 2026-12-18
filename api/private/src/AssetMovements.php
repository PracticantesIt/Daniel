<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Movimientos de activos, su evidencia y los vínculos entre activos. */
trait ManagesAssetMovements
{
    private function movementSelect(): string
    {
        return "SELECT m.*,c.equipo_id,c.id AS perfil,COALESCE(i.codigo_inventario,c.codigo) AS codigo,
                    COALESCE(i.modelo,c.nombre) AS nombre,u.nombre_usuario AS actor,d.asignacion_id AS acta_devolucion,
                    COALESCE(e.etapa_seguimiento,c.etapa_seguimiento) AS periodo
                FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                LEFT JOIN activos_devoluciones d ON d.movimiento_id=m.id
                LEFT JOIN equipos e ON e.id=c.equipo_id
                LEFT JOIN v_inventario_actual i ON i.id=c.equipo_id JOIN usuarios u ON u.id=m.actor_id";
    }

    private function assetMovementRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'], 'kind'=>$row['equipo_id'] === null ? 'catalogo' : 'equipo',
            'assetId'=>(string)($row['equipo_id'] ?? $row['perfil']),
            'code'=>$row['codigo'], 'name'=>$row['nombre'], 'type'=>$row['tipo'], 'date'=>$row['fecha'],
            'outcome'=>$row['resultado'], 'custodian'=>$row['custodio'], 'detail'=>$row['detalle'],
            'evidence'=>$row['evidencia'], 'vendor'=>$row['proveedor'], 'approvedBy'=>$row['autorizado_por'],
            'controls'=>$row['controles'] === null ? null : json_decode($row['controles'], true, 8, JSON_THROW_ON_ERROR),
            'assignmentId'=>$row['asignacion_id'] === null ? null : (string)$row['asignacion_id'],
            'actor'=>$row['actor'], 'createdAt'=>$row['creado_en'],
            'disposal'=>$row['baja_detalle'] === null ? null : json_decode($row['baja_detalle'],true,8,JSON_THROW_ON_ERROR),
            'returnChecklist'=>($row['acta_devolucion'] ?? null) !== null,
        ];
    }

    public function assetMovements(array $query, ?string $kind = null, ?EntityId $id = null): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query, ['type','q','evidence','period','page']);
        $type = queryText($query, 'type', 16, 'all');
        $search = queryText($query, 'q');
        $select = $this->movementSelect() . ' WHERE 1=1';
        $parameters = [];
        $period = assetChoice(queryText($query,'period',10,'all'),['all','nuevo','anterior'],'Etapa de seguimiento inválida.');
        $select .= ' AND (' . $this->assetPeriodCondition($period,'COALESCE(e.etapa_seguimiento,c.etapa_seguimiento)') . ')';
        $evidence = assetChoice(queryText($query, 'evidence', 8, 'all'), ['all','missing'], 'Filtro de evidencia inválido.');
        if ($evidence === 'missing') { $select .= " AND NULLIF(TRIM(m.evidencia),'') IS NULL"; }
        if ($type !== 'all') {
            $select .= ' AND m.tipo=?';
            $parameters[] = assetChoice($type, array_keys(ASSET_OUTCOMES), 'Tipo de movimiento inválido.');
        }
        if ($id !== null) {
            $row = $this->assetRow($kind ?? 'equipo', $id);
            $select .= ' AND m.activo_id=?';
            $parameters[] = $row['perfil'] ?? '0';
        }
        if ($search !== '') {
            $payroll = $this->responsiblePayroll('persona');
            $select .= " AND (COALESCE(i.codigo_inventario,c.codigo) LIKE ? ESCAPE '=' OR COALESCE(i.modelo,c.nombre) LIKE ? ESCAPE '='
                OR m.custodio LIKE ? ESCAPE '=' OR m.evidencia LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM asignaciones a JOIN responsables persona ON persona.id=a.responsable_id
                    WHERE a.id=m.asignacion_id AND $payroll LIKE ? ESCAPE '='))";
            array_push($parameters, ...array_fill(0, 5, searchLike($search)));
        }
        return $this->registryPage($select, $parameters, ' ORDER BY m.fecha DESC,m.id DESC', queryPage($query),
            fn(array $row): array => $this->assetMovementRecord($row));
    }

    public function assetMovement(EntityId $id): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        $row = $this->query($this->movementSelect() . ' WHERE m.id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Movimiento no encontrado.'); }
        return $this->assetMovementRecord($row);
    }

    public function addAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        if ($kind === 'equipo' && $input['type'] === 'DEVOLUCION' && $input['outcome'] === 'RECIBIDO') {
            throw new HttpFailure(409,'Usa Devolver equipo para validar el checklist y registrar el comprobante firmado.');
        }
        if ($kind === 'equipo' && $input['type'] === 'DISPOSICION') {
            throw new HttpFailure(409,'Usa Baja segura para documentar la autorización y el manejo de la información.');
        }
        return $this->transaction(function () use ($actor,$kind,$id,$input,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            return $this->recordAssetMovement($actor,$kind,$id,$input,$requestId);
        });
    }

    private function recordAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array
    {
        $row = $this->assetRow($kind, $id, lock: true);
        $assignmentId = null;
        $movementCustodian = $row['custodio'];
        if ($input['type'] === 'RECEPCION' && $row['custodio'] === null) {
            throw new HttpFailure(409, 'Asigna un custodio antes de registrar la recepción firmada.');
        }
        if (in_array($input['type'], ['RECEPCION','DEVOLUCION'], true)) {
            $assignmentId = $row['asignacion_id'] === null ? null : (string)$row['asignacion_id'];
            if ($kind === 'equipo') {
                $person = $input['assignmentId'] === null ? false : $this->query(
                    'SELECT r.nombre FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id
                     WHERE a.id=? AND a.equipo_id=? AND a.vigente=1 FOR UPDATE',
                    [$input['assignmentId'],$id->value])->fetch();
                if (!$person) { throw new HttpFailure(409, 'La asignación vigente cambió. Vuelve a abrir la ficha del equipo.'); }
                $assignmentId = $input['assignmentId'];
                $movementCustodian = $person['nombre'];
            }
            if ($kind === 'catalogo' && ($row['custodio'] === null || $input['version'] !== $row['version'])) {
                throw new HttpFailure(409, 'Revisa el custodio actual antes de registrar este movimiento.');
            }
        }
        if ($input['type'] === 'DISPOSICION' && !in_array($row['estado'], ['BAJA','LEGADO_3'], true)
            && !($row['tipo'] === 'OTRO' && $row['estado'] === 'LEGADO_0')) {
            throw new HttpFailure(409, 'Da de baja el activo antes de registrar su disposición.');
        }
        $profile = $this->assetProfile($row, $actor);
        $this->query('INSERT INTO activos_movimientos(activo_id,asignacion_id,tipo,fecha,resultado,custodio,detalle,evidencia,
            proveedor,autorizado_por,controles,baja_detalle,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [$profile,$assignmentId,$input['type'],$input['date'],$input['outcome'],$movementCustodian,$input['detail'],
             $input['evidence'],$input['vendor'],$input['approvedBy'],
             $input['controls'] === null ? null : json_encode($input['controls'], JSON_THROW_ON_ERROR),
             isset($input['disposal']) ? json_encode($input['disposal'],JSON_THROW_ON_ERROR) : null,$actor->value]);
        $movement = (string)$this->connection()->lastInsertId();
        if ($input['type'] === 'DEVOLUCION' && $input['outcome'] === 'RECIBIDO') {
            if ($kind === 'equipo') {
                $this->closeDestinationAssignment($id->value, $assignmentId, $actor, $requestId);
                $this->query('UPDATE equipos SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$id->value]);
            } else {
                $this->query('UPDATE activos_control SET custodio=NULL,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$profile]);
            }
        }
        $saved = $this->assetMovementRecord($this->query($this->movementSelect() . ' WHERE m.id=?', [$movement])->fetch());
        $this->changeAudit('ACTIVO_MOVIMIENTO_REGISTRADO', 'activos_movimientos', $movement, $actor, null, $saved,
            $requestId, $kind === 'equipo' ? $id->value : null);
        return $saved;
    }

    public function saveMovementEvidence(UserId $actor, EntityId $id, ?string $previous, string $evidence, string $requestId): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        return $this->transaction(function () use ($actor,$id,$previous,$evidence,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $row = $this->query('SELECT m.evidencia,c.equipo_id FROM activos_movimientos m
                JOIN activos_control c ON c.id=m.activo_id WHERE m.id=? FOR UPDATE', [$id->value])->fetch();
            if (!$row) { throw new HttpFailure(404, 'Movimiento no encontrado.'); }
            if ($row['evidencia'] !== $evidence) {
                if ($row['evidencia'] !== $previous) {
                    throw new HttpFailure(409, 'La referencia cambió. Actualiza la lista antes de editarla.');
                }
                $this->query('UPDATE activos_movimientos SET evidencia=? WHERE id=?', [$evidence,$id->value]);
                $this->changeAudit('ACTIVO_EVIDENCIA_ACTUALIZADA', 'activos_movimientos', $id->value, $actor,
                    ['evidence'=>$previous], ['evidence'=>$evidence], $requestId,
                    $row['equipo_id'] === null ? null : (string)$row['equipo_id']);
            }
            return $this->assetMovementRecord($this->query($this->movementSelect() . ' WHERE m.id=? FOR UPDATE', [$id->value])->fetch());
        });
    }

    public function addAssetLink(UserId $actor, string $kind, EntityId $id, string $targetKind, EntityId $target, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$targetKind,$target,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $source = $this->assetRow($kind, $id);
            $destination = $this->assetRow($targetKind, $target);
            if ($source['categoria'] !== 'INFORMACION' || $destination['categoria'] === 'INFORMACION') {
                throw new HttpFailure(400, 'Vincula un activo de información con un activo de apoyo.');
            }
            $sourceProfile = $this->assetProfile($source, $actor);
            $targetProfile = $this->assetProfile($destination, $actor);
            if ($this->query('SELECT 1 FROM activos_apoyos WHERE informacion_id=? AND apoyo_id=?', [$sourceProfile,$targetProfile])->fetchColumn()) {
                throw new HttpFailure(409, 'El vínculo ya está registrado.');
            }
            $this->query('INSERT INTO activos_apoyos(informacion_id,apoyo_id,creado_por) VALUES (?,?,?)',
                [$sourceProfile,$targetProfile,$actor->value]);
            $link = (string)$this->connection()->lastInsertId();
            $record = ['id'=>$link,'kind'=>$targetKind,'assetId'=>$target->value,'code'=>$destination['codigo']];
            $this->changeAudit('ACTIVO_APOYO_VINCULADO', 'activos_apoyos', $link, $actor, null, $record, $requestId,
                $targetKind === 'equipo' ? $target->value : null);
            return $record;
        });
    }

    public function removeAssetLink(UserId $actor, string $kind, EntityId $id, EntityId $link, string $requestId): void
    {
        $this->requireAssetSchema();
        $this->transaction(function () use ($actor,$kind,$id,$link,$requestId): void {
            $this->lockInventory();
            $this->lockEditor($actor);
            $source = $this->assetRow($kind, $id);
            $before = $this->query('SELECT id,apoyo_id FROM activos_apoyos WHERE id=? AND informacion_id=? FOR UPDATE',
                [$link->value,$source['perfil']])->fetch();
            if (!$before) { throw new HttpFailure(404, 'Vínculo no encontrado.'); }
            $this->query('DELETE FROM activos_apoyos WHERE id=?', [$link->value]);
            $this->changeAudit('ACTIVO_APOYO_RETIRADO', 'activos_apoyos', $link->value, $actor,
                ['supportProfile'=>(string)$before['apoyo_id']], null, $requestId);
        });
    }
}
