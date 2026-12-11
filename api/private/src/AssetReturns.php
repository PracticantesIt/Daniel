<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/ReturnSignatures.php';

interface AssetReturnRepository extends ReturnSignatureRepository
{
    public function returnDetail(EntityId $assignment): array;
    public function updateReturn(UserId $actor, EntityId $assignment, string $action, array $input, string $requestId): array;
    public function returnGroup(EntityId $person): array;
    public function updateReturnGroup(UserId $actor, EntityId $person, string $action, array $items, array $receipt, string $requestId): array;
}

function returnUploadPath(string $path): bool
{
    return (bool)preg_match('#^/assets/(?:(?:assignments/[1-9][0-9]{0,19}/return|responsibles/[1-9][0-9]{0,19}/returns)/complete|actas-firma/asignacion/[1-9][0-9]{0,19})$#D',$path);
}

trait ManagesAssetReturns
{
    use ManagesReturnSignatures;

    private function returnDraft(?array $row): ?array
    {
        if ($row === null) { return null; }
        return [
            'version'=>$row['actualizado_en'], 'printed'=>$row['impresion_en'] !== null,
            'checklist'=>json_decode($row['datos'],true,12,JSON_THROW_ON_ERROR),
            'movementId'=>$row['movimiento_id'] === null ? null : (string)$row['movimiento_id'],
            'receipt'=>$row['recepcion'] === null ? null : json_decode($row['recepcion'],true,8,JSON_THROW_ON_ERROR),
        ];
    }

    private function returnAssignment(EntityId $assignment, bool $lock = false): array
    {
        $origin = $this->hasIdentitySchema() ? 'r.area_origen_id,' : '';
        $row = $this->query("SELECT a.equipo_id,a.responsable_id,a.vigente,r.nombre AS responsable,ar.nombre AS area,
            (SELECT origen.nombre FROM areas origen WHERE origen.id=COALESCE($origin
                (SELECT primera.area_id FROM asignaciones primera WHERE primera.responsable_id=r.id
                  ORDER BY primera.iniciada_en,primera.id LIMIT 1),a.area_id)) AS area_entrega,
            a.area_id,a.ubicacion_id,
            l.nombre AS ubicacion,v.modelo,v.tipo,v.numero_serie,v.actualizado_en,v.estado_operativo
            FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id JOIN areas ar ON ar.id=a.area_id
            JOIN ubicaciones l ON l.id=a.ubicacion_id JOIN v_inventario_actual v ON v.id=a.equipo_id WHERE a.id=?"
            . ($lock ? ' FOR UPDATE' : ''),[$assignment->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Asignación con responsable no encontrada.'); }
        $identifiers = match ($row['tipo']) {
            'TELEFONO' => $this->query('SELECT imei FROM equipo_imeis WHERE equipo_id=? ORDER BY ranura',[$row['equipo_id']])
                ->fetchAll(\PDO::FETCH_COLUMN),
            default => $row['numero_serie'] !== null && trim($row['numero_serie']) !== '' ? [$row['numero_serie']] : [],
        };
        $label = $identifiers === [] ? 'Id del equipo' : ($row['tipo'] === 'TELEFONO' ? 'IMEI' : 'Número de serie');
        return [
            'assignmentId'=>$assignment->value, 'equipmentId'=>(string)$row['equipo_id'],
            'responsibleId'=>(string)$row['responsable_id'], 'responsible'=>$row['responsable'],
            'area'=>$row['area'], 'deliveredArea'=>$row['area_entrega'] ?? $row['area'], 'location'=>$row['ubicacion'], 'model'=>$row['modelo'],
            'areaId'=>(string)$row['area_id'], 'locationId'=>(string)$row['ubicacion_id'],
            'active'=>$row['vigente'] !== null, 'equipmentVersion'=>$row['actualizado_en'],
            'retired'=>in_array($row['estado_operativo'],['BAJA','LEGADO_3'],true)
                || ($row['tipo']==='OTRO' && $row['estado_operativo']==='LEGADO_0'),
            'otherResponsibles'=>(int)$this->query('SELECT COUNT(*) FROM asignaciones WHERE equipo_id=? AND vigente=1
                AND responsable_id IS NOT NULL AND id<>?',[$row['equipo_id'],$assignment->value])->fetchColumn(),
            'identifierLabel'=>$label, 'identifiers'=>$identifiers === [] ? [(string)$row['equipo_id']] : array_map('trim',$identifiers),
        ];
    }

    private function loadReturnDraft(EntityId $assignment, bool $lock = false): ?array
    {
        $row = $this->query('SELECT * FROM activos_devoluciones WHERE asignacion_id=?' . ($lock ? ' FOR UPDATE' : ''),
            [$assignment->value])->fetch();
        return $this->returnDraft($row ?: null);
    }

    public function returnDetail(EntityId $assignment): array
    {
        $this->requireOperationalSchema();
        return $this->transaction(fn(): array => $this->returnAssignment($assignment) + ['draft'=>$this->loadReturnDraft($assignment)]);
    }

    private function prepareReturn(UserId $actor, EntityId $assignment, array $context, ?array $draft, array $input, string $requestId): array
    {
        if ($context['responsibleId'] !== $input['responsibleId']) {
            throw new HttpFailure(409,'La persona seleccionada no corresponde a esta asignación. Vuelve a abrir la devolución.');
        }
        $match = array_search(strtoupper(trim($input['identifier'])),array_map('strtoupper',$context['identifiers']),true);
        if ($match === false) {
            $label = match ($context['identifierLabel']) {
                'IMEI'=>'El IMEI', 'Número de serie'=>'El número de serie', default=>'El identificador',
            };
            throw new HttpFailure(409,$label.' capturado no coincide con el registrado para este equipo.');
        }
        $handover = $input['handover'];
        if ($handover !== null && ($handover['destination'] === 'COMPARTIDO') !== ($context['otherResponsibles'] > 0)) {
            throw new HttpFailure(409,'Cambió la custodia compartida. Vuelve a abrir el checklist.');
        }
        $data = [
            'equipmentVersion'=>$context['equipmentVersion'], 'equipmentId'=>$context['equipmentId'],
            'responsible'=>$context['responsible'], 'model'=>$context['model'], 'area'=>$context['area'], 'location'=>$context['location'],
            'deliveredArea'=>$context['deliveredArea'],
            'identifierLabel'=>$context['identifierLabel'], 'identifier'=>$context['identifiers'][$match], 'date'=>$input['date'],
            'accessories'=>$input['accessories'],'condition'=>$input['condition'],'damage'=>$input['damage'],'backup'=>$input['backup'],
            'completeness'=>$input['completeness'],
            'handover'=>$handover,
        ];
        if (isset($input['receivedBy'])) { $data['receivedBy'] = $input['receivedBy']; }
        if (isset($input['valuation'])) {
            if ($input['completeness'] !== 'INCOMPLETO') {
                throw new HttpFailure(400,'Registra un valor solo cuando haya faltantes.');
            }
            $data['valuation'] = $input['valuation'];
        }
        if (isset($input['group'])) { $data['group'] = $input['group']; }
        if ($context['otherResponsibles'] === 0 && $input['handover'] !== null
            && $input['handover']['destination'] === 'ALMACEN'
            && ($input['condition'] === 'DANADO' || $input['completeness'] !== 'COMPLETO'
                || in_array('PENDIENTE',[$input['handover']['reset'],$input['handover']['credentialChange']],true))) {
            throw new HttpFailure(400,'Envía el equipo a revisión si tiene daños, faltantes o tareas pendientes.');
        }
        if ($draft && $draft['checklist'] === $data) { return $draft; }
        if ($input['version'] !== ($draft['version'] ?? null)) { throw new HttpFailure(409,'El checklist cambió. Vuelve a abrirlo.'); }
        $this->query('INSERT INTO activos_devoluciones(asignacion_id,datos,preparado_por) VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE datos=VALUES(datos),preparado_por=VALUES(preparado_por),impresion_en=NULL,
                actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND))',
            [$assignment->value,json_encode($data,JSON_THROW_ON_ERROR),$actor->value]);
        $saved = $this->loadReturnDraft($assignment,true);
        $this->changeAudit('DEVOLUCION_CHECKLIST_GUARDADO','activos_devoluciones',$assignment->value,$actor,$draft,$saved,$requestId,$context['equipmentId']);
        return $saved;
    }

    private function finishReturn(UserId $actor, EntityId $assignment, array $context, array $draft, array $input, string $requestId, ?string $sharedAttachment = null): string
    {
        if (!$draft['printed']) { throw new HttpFailure(409,'Genera el acta de esta revisión antes de registrar la recepción.'); }
        $checklist = $draft['checklist'];
        $receipt = ['deliveredBy'=>$input['deliveredBy'],'receivedBy'=>$input['receivedBy'],'evidence'=>$input['evidence']];
        $movement = $this->recordAssetMovement($actor,'equipo',new EntityId($context['equipmentId']),[
            'type'=>'DEVOLUCION','date'=>$checklist['date'],'outcome'=>'RECIBIDO','assignmentId'=>$assignment->value,
            'detail'=>'Devolución con checklist y comprobante firmado.','evidence'=>$input['evidence'],
            'vendor'=>null,'approvedBy'=>null,'controls'=>null,'version'=>null,
        ],$requestId);
        if (isset($input['pdf'])) {
            $this->archiveMovementEvidence($actor,new EntityId($movement['id']),$input['pdf'],$context['equipmentId'],$requestId);
        }
        if ($sharedAttachment !== null) { $receipt['attachmentMovementId'] = $sharedAttachment; }
        $handover = $checklist['handover'] ?? null;
        if ($context['otherResponsibles'] === 0 && $handover !== null) {
            $this->releaseReturnedEquipment($actor,$context,$handover['destination'],$input['deliveredBy'],$requestId);
        }
        $this->query('UPDATE activos_devoluciones SET movimiento_id=?,recepcion=? WHERE asignacion_id=?',
            [$movement['id'],json_encode($receipt,JSON_THROW_ON_ERROR),$assignment->value]);
        $this->changeAudit('DEVOLUCION_FIRMADA_REGISTRADA','activos_devoluciones',$assignment->value,$actor,null,
            ['movementId'=>$movement['id']]+$receipt,$requestId,$context['equipmentId']);

        $items = $this->query("SELECT i.id FROM activos_salida_items i JOIN activos_salidas s ON s.id=i.salida_id
            WHERE i.asignacion_id=? AND i.resultado='PENDIENTE' AND s.cerrado_en IS NULL FOR UPDATE",[$assignment->value])->fetchAll(\PDO::FETCH_COLUMN);
        foreach ($items as $item) {
            $this->query("UPDATE activos_salida_items SET resultado='COMPLETADO',fecha=?,evidencia=?,movimiento_id=?,
                revisado_por=?,revisado_en=UTC_TIMESTAMP(6) WHERE id=?",
                [$checklist['date'],$input['evidence'],$movement['id'],$actor->value,(string)$item]);
            $this->changeAudit('BAJA_PERSONAL_PUNTO_RESUELTO','activos_salida_items',(string)$item,$actor,
                ['outcome'=>'PENDIENTE'],['outcome'=>'COMPLETADO','movementId'=>$movement['id'],'evidence'=>$input['evidence']],
                $requestId,$context['equipmentId']);
        }
        return $movement['id'];
    }

    private function releaseReturnedEquipment(UserId $actor, array $context, string $destination, string $deliveredBy, string $requestId): void
    {
        $id = $context['equipmentId'];
        $before = $this->equipment(new EntityId($id))->jsonSerialize();
        $state = $this->query('SELECT id FROM estados_equipo WHERE codigo=?',[$destination])->fetchColumn();
        if ($state === false) { throw new \RuntimeException('RETURN_STATE_MISSING'); }
        $this->updateDestination($id,new Destination(new EntityId($context['areaId']),new EntityId($context['locationId']),null,null,[]),$actor,$requestId);
        $this->query('UPDATE equipos SET estado_id=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$state,$id]);
        if ($destination === 'ALMACEN') {
            $returnerId = strcasecmp($context['responsible'],$deliveredBy) === 0 ? $context['responsibleId'] : null;
            $this->changeAudit('ENTREGA_ALMACEN_REGISTRADA','equipos',$id,$actor,
                ['responsibleId'=>$before['warehouseReturnerId'],'name'=>$before['warehouseReturner']],
                ['responsibleId'=>$returnerId,'name'=>$deliveredBy],$requestId,$id);
        }
        $this->changeAudit('EQUIPO_ACTUALIZADO','equipos',$id,$actor,$before,$this->equipment(new EntityId($id)),$requestId,$id,'Estatus después de la devolución.');
    }

    public function updateReturn(UserId $actor, EntityId $assignment, string $action, array $input, string $requestId): array
    {
        $this->requireOperationalSchema();
        if (isset($input['pdf'])) { $this->requireMovementEvidenceSchema(); }
        return $this->transaction(function () use ($actor,$assignment,$action,$input,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $context = $this->returnAssignment($assignment,true);
            $draft = $this->loadReturnDraft($assignment,true);
            if (isset($draft['checklist']['group']) && $draft['movementId'] === null) {
                throw new HttpFailure(409,'Este checklist pertenece a un acta conjunta. Ábrela desde Registro por responsable.');
            }
            if ($draft && $draft['movementId'] !== null) {
                if ($action !== 'prepare' && $input['version'] === $draft['version']) {
                    if ($action === 'print' || $draft['receipt'] === array_intersect_key($input,$draft['receipt'])) {
                        if (isset($input['pdf'])) {
                            $archived = $this->query('SELECT sha256 FROM activos_movimientos_evidencias WHERE movimiento_id=?',
                                [$draft['movementId']])->fetchColumn();
                            if ($archived === false || !hash_equals($archived,hash('sha256',$input['pdf'],true))) {
                                throw new HttpFailure(409,'La devolución ya tiene un cierre registrado.');
                            }
                        }
                        return $context + ['draft'=>$draft];
                    }
                }
                throw new HttpFailure(409,'Esta devolución ya fue registrada.');
            }
            if (!$context['active']) { throw new HttpFailure(409,'La asignación ya cambió. Abre la ficha vigente del equipo.'); }
            if ($action === 'prepare') { return $context + ['draft'=>$this->prepareReturn($actor,$assignment,$context,$draft,$input,$requestId)]; }
            if (!$draft || $draft['version'] !== $input['version'] || $draft['checklist']['equipmentVersion'] !== $context['equipmentVersion']) {
                throw new HttpFailure(409,'Los datos cambiaron. Revisa y guarda el checklist antes de continuar.');
            }
            if ($action === 'print') {
                $this->markReturnPrinted($actor,$assignment,$context,$draft,$requestId);
            } else {
                $this->finishReturn($actor,$assignment,$context,$draft,$input,$requestId);
                $context['active'] = false;
            }
            return $context + ['draft'=>$this->loadReturnDraft($assignment,true)];
        });
    }

    private function markReturnPrinted(UserId $actor, EntityId $assignment, array $context, array $draft, string $requestId): void
    {
        if ($draft['printed']) { return; }
        $this->query('UPDATE activos_devoluciones SET impresion_en=UTC_TIMESTAMP(6) WHERE asignacion_id=?',[$assignment->value]);
        $this->changeAudit('DEVOLUCION_COMPROBANTE_ABIERTO','activos_devoluciones',$assignment->value,$actor,null,
            ['version'=>$draft['version']],$requestId,$context['equipmentId']);
    }

    public function returnGroup(EntityId $person): array
    {
        $this->requireOperationalSchema();
        return $this->transaction(function () use ($person): array {
            $name = $this->query('SELECT nombre FROM responsables WHERE id=?',[$person->value])->fetchColumn();
            if ($name === false) { throw new HttpFailure(404,'Responsable no encontrado.'); }
            $ids = $this->query("SELECT a.id FROM asignaciones a JOIN v_inventario_actual v ON v.id=a.equipo_id
                WHERE a.responsable_id=? AND a.vigente=1 AND v.estado_operativo NOT IN ('BAJA','LEGADO_3')
                    AND NOT (v.tipo='OTRO' AND v.estado_operativo='LEGADO_0')
                ORDER BY v.modelo,a.id",[$person->value])->fetchAll(\PDO::FETCH_COLUMN);
            $items = [];
            foreach ($ids as $id) {
                $assignment = new EntityId((string)$id);
                $items[] = $this->returnAssignment($assignment) + ['draft'=>$this->loadReturnDraft($assignment)];
            }
            return ['name'=>$name,'items'=>$items];
        });
    }

    public function updateReturnGroup(UserId $actor, EntityId $person, string $action, array $items, array $receipt, string $requestId): array
    {
        $this->requireOperationalSchema();
        if ($action === 'complete') { $this->requireMovementEvidenceSchema(); }
        return $this->transaction(function () use ($actor,$person,$action,$items,$receipt,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $ids = array_map('strval',array_keys($items));
            sort($ids,SORT_STRING);
            $contexts = $drafts = [];
            foreach ($ids as $id) {
                $assignment = new EntityId($id);
                $context = $this->returnAssignment($assignment,true);
                if ($context['responsibleId'] !== $person->value) { throw new HttpFailure(409,'Un equipo ya no corresponde a este responsable.'); }
                $draft = $this->loadReturnDraft($assignment,true);
                $previousGroup = $draft['checklist']['group'] ?? null;
                if (($previousGroup !== null && $previousGroup !== $ids) || ($action !== 'prepare' && $previousGroup !== $ids)) {
                    throw new HttpFailure(409,'Selecciona los mismos equipos con los que se guardó el acta conjunta.');
                }
                if ($action === 'reset' && (!$draft || $draft['movementId'] !== null)) {
                    throw new HttpFailure(409,'Solo puedes cambiar la selección de un acta abierta.');
                }
                if ($action !== 'prepare' && $action !== 'reset' && (!$draft || $draft['version'] !== $items[$id]['version']
                    || ($draft['movementId'] === null && $draft['checklist']['equipmentVersion'] !== $context['equipmentVersion']))) {
                    throw new HttpFailure(409,'El checklist de '.$context['model'].' cambió. Vuelve a abrir el acta.');
                }
                if ($draft && $draft['movementId'] !== null) {
                    if ($action !== 'complete'
                        || array_intersect_key($draft['receipt'],array_flip(['deliveredBy','receivedBy','evidence']))
                            !== array_intersect_key($receipt,$draft['receipt'])) {
                        throw new HttpFailure(409,'Esta devolución conjunta ya se registró.');
                    }
                } elseif ($action !== 'reset' && (!$context['active'] || $context['retired'])) {
                    throw new HttpFailure(409,'La asignación de '.$context['model'].' ya cambió.');
                }
                $contexts[$id] = $context;
                $drafts[$id] = $draft;
            }
            $closed = array_filter($drafts,static fn(?array $draft): bool => isset($draft['movementId']));
            if ($closed) {
                if (count($closed) !== count($ids)) { throw new HttpFailure(409,'El acta ya fue cerrada en parte.'); }
                $first = reset($closed);
                $hash = $this->movementEvidenceHash(new EntityId($first['movementId']));
                if ($hash === false || !hash_equals($hash,hash('sha256',$receipt['pdf'],true))) {
                    throw new HttpFailure(409,'Ya hay un acta firmada archivada para estos equipos.');
                }
            }
            $records = [];
            $archive = null;
            $changed = false;
            foreach (array_keys($items) as $key) {
                $id = (string)$key;
                $assignment = new EntityId($id);
                $context = $contexts[$id];
                $draft = $drafts[$id];
                try {
                    if ($action === 'prepare') {
                        $saved = $this->prepareReturn($actor,$assignment,$context,$draft,$items[$id]+['group'=>$ids],$requestId);
                        $changed = $changed || $saved['version'] !== ($draft['version'] ?? null);
                    } elseif ($action === 'reset') {
                        $this->query("UPDATE activos_devoluciones SET datos=JSON_REMOVE(datos,'$.group'),impresion_en=NULL,
                            actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE asignacion_id=?",[$id]);
                        $this->changeAudit('DEVOLUCION_SELECCION_REABIERTA','activos_devoluciones',$id,$actor,null,
                            ['assignments'=>$ids],$requestId,$context['equipmentId']);
                    } elseif ($action === 'print') {
                        $this->markReturnPrinted($actor,$assignment,$context,$draft,$requestId);
                    } elseif (!$closed) {
                        $movement = $this->finishReturn($actor,$assignment,$context,$draft,
                            $archive === null ? $receipt : array_diff_key($receipt,['pdf'=>true]),$requestId,$archive);
                        $archive ??= $movement;
                        $context['active'] = false;
                    }
                } catch (HttpFailure $error) {
                    throw new HttpFailure($error->status,$context['model'].' · '.$error->getMessage());
                }
                $records[] = $context + ['draft'=>$this->loadReturnDraft($assignment,true)];
            }
            if ($changed) {
                $this->query('UPDATE activos_devoluciones SET impresion_en=NULL WHERE asignacion_id IN ('
                    .implode(',',array_fill(0,count($ids),'?')).')',$ids);
                foreach ($records as &$record) { $record['draft']['printed'] = false; }
                unset($record);
            }
            return $records;
        });
    }
}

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
    exactFields($data,['reset','credentialChange','documents','destination']);
    $options = ['REALIZADO','NO_APLICA','PENDIENTE'];
    return [
        'reset'=>assetChoice($data['reset'],$options,'Indica el resultado del restablecimiento.'),
        'credentialChange'=>assetChoice($data['credentialChange'],$options,'Indica el resultado del cambio de contraseña del equipo.'),
        'documents'=>dataText($data['documents'],500,true),
        'destination'=>assetChoice($data['destination'],['ALMACEN','MANTENIMIENTO','COMPARTIDO'],'Selecciona el destino del equipo devuelto.'),
    ];
}
