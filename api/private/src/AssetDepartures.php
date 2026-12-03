<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface AssetDepartureRepository
{
    public function departurePage(array $query): array;
    public function departureDetail(EntityId $id): array;
    public function openDeparture(UserId $actor, EntityId $responsible, string $folio, string $requestId): array;
    public function updateDeparture(UserId $actor, EntityId $id, string $action, array $input, string $requestId): array;
}

trait ManagesAssetDepartures
{
    private function requireDepartureSchema(): void
    {
        $ready = (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME IN ('activos_salidas','activos_salida_items')")->fetchColumn();
        if ($ready !== 2) { throw new HttpFailure(503, 'Importa 008_salidas_activos.sql para habilitar las bajas de personal.'); }
    }

    private function departureSelect(): string
    {
        return "SELECT s.*,r.nombre AS responsable,creador.nombre_usuario AS creador,cierre.nombre_usuario AS cierre,
            (SELECT COUNT(*) FROM activos_salida_items i WHERE i.salida_id=s.id AND
                (i.resultado='PENDIENTE' OR (s.cerrado_en IS NULL AND i.tipo='ACCESOS' AND i.sap_estado IS NULL))) AS pendientes
            FROM activos_salidas s JOIN responsables r ON r.id=s.responsable_id JOIN usuarios creador ON creador.id=s.creado_por
            LEFT JOIN usuarios cierre ON cierre.id=s.cerrado_por";
    }

    private function departureRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'], 'responsibleId'=>(string)$row['responsable_id'], 'responsible'=>$row['responsable'],
            'folio'=>$row['folio'], 'createdAt'=>$row['creado_en'], 'createdBy'=>$row['creador'],
            'closedAt'=>$row['cerrado_en'], 'closedBy'=>$row['cierre'], 'pending'=>(int)$row['pendientes'],
        ];
    }

    public function departurePage(array $query): array
    {
        $this->requireDepartureSchema();
        queryFields($query, ['q','status','page']);
        $search = queryText($query, 'q', 100);
        $status = assetChoice(queryText($query, 'status', 8, 'open'), ['all','open','closed'], 'Estado de expediente inválido.');
        $sql = $this->departureSelect() . ' WHERE 1=1';
        $values = [];
        if ($status !== 'all') { $sql .= $status === 'open' ? ' AND s.cerrado_en IS NULL' : ' AND s.cerrado_en IS NOT NULL'; }
        if ($search !== '') {
            $sql .= " AND (".$this->responsibleMatches('r')." OR s.folio LIKE ? ESCAPE '=' OR CAST(s.id AS CHAR)=?)";
            $values = [searchLike($search),searchLike($search),searchLike($search),$search];
        }
        return $this->registryPage($sql,$values,' ORDER BY s.cerrado_en IS NOT NULL,s.id DESC',queryPage($query),
            fn(array $row): array => $this->departureRecord($row));
    }

    private function departureItemRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'], 'type'=>$row['tipo'], 'concept'=>$row['concepto'],
            'equipmentId'=>$row['equipo_id'] === null ? null : (string)$row['equipo_id'],
            'assignmentId'=>$row['asignacion_id'] === null ? null : (string)$row['asignacion_id'],
            'assignmentActive'=>$row['vigente'] !== null, 'outcome'=>$row['resultado'], 'date'=>$row['fecha'],
            'evidence'=>$row['evidencia'], 'movementId'=>$row['movimiento_id'] === null ? null : (string)$row['movimiento_id'],
            'checkedBy'=>$row['revisor'], 'sap'=>$row['sap_estado'], 'returnChecklist'=>$row['acta_devolucion'] !== null,
        ];
    }

    private function departureItemSelect(): string
    {
        return 'SELECT i.*,a.equipo_id,a.vigente,u.nombre_usuario AS revisor,d.asignacion_id AS acta_devolucion FROM activos_salida_items i
            LEFT JOIN activos_devoluciones d ON d.movimiento_id=i.movimiento_id LEFT JOIN asignaciones a ON a.id=i.asignacion_id LEFT JOIN usuarios u ON u.id=i.revisado_por';
    }

    public function departureDetail(EntityId $id): array
    {
        $this->requireDepartureSchema();
        return $this->transaction(fn(): array => $this->readDeparture($id));
    }

    private function readDeparture(EntityId $id, bool $lock = false): array
    {
        $locking = $lock ? ' FOR UPDATE' : '';
        $row = $this->query($this->departureSelect() . ' WHERE s.id=?' . $locking, [$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404, 'Expediente no encontrado.'); }
        $items = $this->query($this->departureItemSelect() . ' WHERE i.salida_id=? ORDER BY i.id' . $locking, [$id->value])->fetchAll();
        $row['pendientes'] = count(array_filter($items, static fn(array $item): bool =>
            $item['resultado'] === 'PENDIENTE' || ($row['cerrado_en'] === null && $item['tipo'] === 'ACCESOS' && $item['sap_estado'] === null)));
        return ['departure'=>$this->departureRecord($row), 'items'=>array_map(fn(array $item): array => $this->departureItemRecord($item), $items)];
    }

    private function untrackedDepartureAssignments(string $joins = ''): string
    {
        return 'FROM asignaciones a ' . $joins . ' LEFT JOIN activos_salida_items i ON i.asignacion_id=a.id AND i.salida_id=?
            WHERE a.responsable_id=? AND a.vigente=1 AND i.id IS NULL';
    }

    private function addDepartureAssignments(EntityId $id, string $responsibleId): int
    {
        $untracked = $this->untrackedDepartureAssignments('JOIN v_inventario_actual v ON v.id=a.equipo_id');
        $assignments = $this->query('SELECT a.id,v.modelo ' . $untracked . ' ORDER BY a.id FOR UPDATE',
            [$id->value,$responsibleId])->fetchAll();
        foreach ($assignments as $assignment) {
            $this->query("INSERT INTO activos_salida_items(salida_id,tipo,concepto,asignacion_id) VALUES (?,'EQUIPO',?,?)",
                [$id->value,$assignment['modelo'],(string)$assignment['id']]);
        }
        return count($assignments);
    }

    public function openDeparture(UserId $actor, EntityId $responsible, string $folio, string $requestId): array
    {
        $this->requireDepartureSchema();
        return $this->transaction(function () use ($actor,$responsible,$folio,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $existing = $this->query('SELECT id FROM activos_salidas WHERE responsable_id=? AND folio=? FOR UPDATE',
                [$responsible->value,$folio])->fetchColumn();
            if ($existing !== false) { return $this->readDeparture(new EntityId((string)$existing), true); }
            if (!$this->query("SELECT id FROM responsables WHERE id=? AND tipo='PERSONA' AND activo=1 FOR UPDATE", [$responsible->value])->fetchColumn()) {
                throw new HttpFailure(400, 'Selecciona a una persona registrada como responsable.');
            }
            $this->query('INSERT INTO activos_salidas(responsable_id,folio,creado_por) VALUES (?,?,?)', [$responsible->value,$folio,$actor->value]);
            $id = new EntityId((string)$this->connection()->lastInsertId());
            $this->addDepartureAssignments($id,$responsible->value);
            $this->query("INSERT INTO activos_salida_items(salida_id,tipo,concepto) VALUES (?,'ACCESOS','Retiro de accesos y SAP')", [$id->value]);
            $saved = $this->readDeparture($id, true);
            $this->changeAudit('BAJA_PERSONAL_ABIERTA', 'activos_salidas', $id->value, $actor, null, $saved, $requestId);
            return $saved;
        });
    }

    private function existingDepartureReturn(array $item): string
    {
        if ($item['vigente'] !== null) {
            throw new HttpFailure(409,'Completa el checklist de devolución de esta asignación.');
        }
        $movement = $this->query("SELECT id FROM activos_movimientos WHERE asignacion_id=? AND tipo='DEVOLUCION'
            AND resultado='RECIBIDO' ORDER BY fecha DESC,id DESC LIMIT 1 FOR UPDATE", [(string)$item['asignacion_id']])->fetchColumn();
        if ($movement === false) {
            throw new HttpFailure(409,'La asignación cambió y carece de devolución registrada. Documenta lo ocurrido como excepción.');
        }
        return (string)$movement;
    }

    private function resolveDepartureItem(UserId $actor, EntityId $id, array $input, string $requestId): void
    {
        $item = $this->query($this->departureItemSelect() . ' WHERE i.id=? AND i.salida_id=? FOR UPDATE',
            [$input['item']->value,$id->value])->fetch();
        if (!$item) { throw new HttpFailure(404, 'Punto del expediente no encontrado.'); }
        $access = $item['tipo'] === 'ACCESOS';
        if ($access && ($input['sap'] === null || $input['outcome'] !== 'COMPLETADO')) {
            throw new HttpFailure(400,'Documenta el bloqueo de SAP o confirma con evidencia que la persona carece de cuenta.');
        }
        if (!$access && $input['sap'] !== null) { throw new HttpFailure(400,'Registra el estado de SAP en el punto de accesos.'); }
        if ($item['resultado'] !== 'PENDIENTE' && !($access && $item['sap_estado'] === null)) {
            if ($item['resultado'] === $input['outcome'] && $item['fecha'] === $input['date'] &&
                $item['evidencia'] === $input['evidence'] && $item['sap_estado'] === $input['sap']) { return; }
            throw new HttpFailure(409, 'Ese punto ya está resuelto. Actualiza el expediente.');
        }
        $movement = $item['tipo'] === 'EQUIPO' && $input['outcome'] === 'COMPLETADO'
            ? $this->existingDepartureReturn($item) : null;
        $this->query('UPDATE activos_salida_items SET resultado=?,fecha=?,evidencia=?,sap_estado=?,movimiento_id=?,revisado_por=?,revisado_en=UTC_TIMESTAMP(6)
            WHERE id=?', [$input['outcome'],$input['date'],$input['evidence'],$input['sap'],$movement,$actor->value,$input['item']->value]);
        $saved = $this->query($this->departureItemSelect() . ' WHERE i.id=? FOR UPDATE', [$input['item']->value])->fetch();
        $this->changeAudit('BAJA_PERSONAL_PUNTO_RESUELTO', 'activos_salida_items', $input['item']->value, $actor,
            $this->departureItemRecord($item), $this->departureItemRecord($saved), $requestId,
            $item['equipo_id'] === null ? null : (string)$item['equipo_id']);
    }

    public function updateDeparture(UserId $actor, EntityId $id, string $action, array $input, string $requestId): array
    {
        $this->requireDepartureSchema();
        return $this->transaction(function () use ($actor,$id,$action,$input,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $row = $this->query('SELECT responsable_id,cerrado_en FROM activos_salidas WHERE id=? FOR UPDATE', [$id->value])->fetch();
            if (!$row) { throw new HttpFailure(404, 'Expediente no encontrado.'); }
            if ($row['cerrado_en'] !== null) {
                if ($action === 'close') { return $this->readDeparture($id, true); }
                throw new HttpFailure(409, 'El expediente ya está cerrado.');
            }
            $responsible = (string)$row['responsable_id'];
            switch ($action) {
                case 'sync':
                    $count = $this->addDepartureAssignments($id,$responsible);
                    if ($count) { $this->changeAudit('BAJA_PERSONAL_EQUIPOS_AGREGADOS', 'activos_salidas', $id->value, $actor,
                        null, ['count'=>$count], $requestId); }
                    break;
                case 'add':
                    $existing = $this->query("SELECT id FROM activos_salida_items WHERE salida_id=? AND tipo='OTRO' AND concepto=? FOR UPDATE",
                        [$id->value,$input['concept']])->fetchColumn();
                    if ($existing === false) {
                        $this->query("INSERT INTO activos_salida_items(salida_id,tipo,concepto) VALUES (?,'OTRO',?)",
                            [$id->value,$input['concept']]);
                        $this->changeAudit('BAJA_PERSONAL_PUNTO_AGREGADO', 'activos_salidas', $id->value, $actor, null, $input, $requestId);
                    }
                    break;
                case 'resolve':
                    $this->resolveDepartureItem($actor,$id,$input,$requestId);
                    break;
                case 'close':
                    if ($this->query("SELECT 1 FROM activos_salida_items WHERE salida_id=? AND tipo='ACCESOS' AND sap_estado IS NULL LIMIT 1 FOR UPDATE", [$id->value])->fetchColumn()) {
                        throw new HttpFailure(409,'Registra el estado de SAP antes de cerrar el expediente.');
                    }
                    if ($this->query("SELECT 1 FROM activos_salida_items WHERE salida_id=? AND resultado='PENDIENTE' LIMIT 1 FOR UPDATE", [$id->value])->fetchColumn()) {
                        throw new HttpFailure(409, 'Resuelve los puntos pendientes antes de cerrar el expediente.');
                    }
                    if ($this->query('SELECT 1 ' . $this->untrackedDepartureAssignments() . ' LIMIT 1 FOR UPDATE', [$id->value,$responsible])->fetchColumn()) {
                        throw new HttpFailure(409, 'Hay nuevas asignaciones. Usa Actualizar equipos y revisa los puntos agregados.');
                    }
                    $this->query('UPDATE activos_salidas SET cerrado_por=?,cerrado_en=UTC_TIMESTAMP(6) WHERE id=?', [$actor->value,$id->value]);
                    $this->changeAudit('BAJA_PERSONAL_CERRADA', 'activos_salidas', $id->value, $actor,
                        ['closedAt'=>null], $this->readDeparture($id, true)['departure'], $requestId);
                    break;
                default:
                    throw new \LogicException('ASSET_DEPARTURE_ACTION');
            }
            return $this->readDeparture($id, true);
        });
    }
}

function handleAssetDepartures(string $method, string $path, array $query, array $body, AssetDepartureRepository $repo,
    UserId $actor, bool $editor, string $requestId): array
{
    if (!$editor) { throw new HttpFailure(403, 'Las bajas de personal requieren permiso de edición.'); }
    if ($path === '/assets/departures') {
        if ($method === 'GET') { return [200,$repo->departurePage($query)]; }
        if ($method === 'POST') {
            exactFields($body, ['responsibleId','folio']);
            return [200,$repo->openDeparture($actor,EntityId::parse($body['responsibleId']),dataText($body['folio'],100),$requestId)];
        }
    } elseif (preg_match('#^/assets/departures/([1-9][0-9]{0,19})(?:/(sync|close|items)(?:/([1-9][0-9]{0,19}))?)?$#D', $path, $parts)) {
        $id = new EntityId($parts[1]);
        $section = $parts[2] ?? '';
        $item = $parts[3] ?? null;
        queryFields($query, []);
        if ($method === 'GET' && $section === '') { return [200,$repo->departureDetail($id)]; }
        if ($method === 'POST' && $item === null && in_array($section, ['sync','close'], true)) {
            exactFields($body, []);
            return [200,$repo->updateDeparture($actor,$id,$section,[],$requestId)];
        }
        if ($method === 'POST' && $section === 'items' && $item === null) {
            exactFields($body, ['concept']);
            return [200,$repo->updateDeparture($actor,$id,'add',['concept'=>dataText($body['concept'],180)],$requestId)];
        }
        if ($method === 'PATCH' && $section === 'items' && $item !== null) {
            exactFields($body, ['outcome','date','evidence', ...(array_key_exists('sap',$body) ? ['sap'] : [])]);
            $input = [
                'item'=>new EntityId($item),
                'outcome'=>assetChoice($body['outcome'], ['COMPLETADO','EXCEPCION'], 'Resultado de revisión inválido.'),
                'date'=>operationalDate($body['date']),
                'sap'=>!isset($body['sap']) ? null : assetChoice($body['sap'],['BLOQUEADO','SIN_CUENTA'],'Estado de SAP inválido.'),
                'evidence'=>dataText($body['evidence'],500),
            ];
            return [200,$repo->updateDeparture($actor,$id,'resolve',$input,$requestId)];
        }
    }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}
