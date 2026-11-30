<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface AssetReturnRepository
{
    public function returnDetail(EntityId $assignment): array;
    public function updateReturn(UserId $actor, EntityId $assignment, string $action, array $input, string $requestId): array;
}

function returnUploadPath(string $path): bool
{
    return (bool)preg_match('#^/assets/assignments/[1-9][0-9]{0,19}/return/complete$#D',$path);
}

trait ManagesAssetReturns
{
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
        $row = $this->query('SELECT a.equipo_id,a.responsable_id,a.vigente,r.nombre AS responsable,ar.nombre AS area,
            a.area_id,a.ubicacion_id,
            l.nombre AS ubicacion,v.modelo,v.tipo,v.numero_serie,v.actualizado_en
            FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id JOIN areas ar ON ar.id=a.area_id
            JOIN ubicaciones l ON l.id=a.ubicacion_id JOIN v_inventario_actual v ON v.id=a.equipo_id WHERE a.id=?'
            . ($lock ? ' FOR UPDATE' : ''),[$assignment->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Asignación con responsable no encontrada.'); }
        $identifiers = match ($row['tipo']) {
            'TELEFONO' => $this->query('SELECT imei FROM equipo_imeis WHERE equipo_id=? ORDER BY ranura',[$row['equipo_id']])
                ->fetchAll(\PDO::FETCH_COLUMN),
            'LAPTOP','PC' => $row['numero_serie'] !== null && trim($row['numero_serie']) !== '' ? [$row['numero_serie']] : [],
            default => [],
        };
        $label = $identifiers === [] ? 'Id del equipo' : ($row['tipo'] === 'TELEFONO' ? 'IMEI' : 'Número de serie');
        return [
            'assignmentId'=>$assignment->value, 'equipmentId'=>(string)$row['equipo_id'],
            'responsibleId'=>(string)$row['responsable_id'], 'responsible'=>$row['responsable'],
            'area'=>$row['area'], 'location'=>$row['ubicacion'], 'model'=>$row['modelo'],
            'areaId'=>(string)$row['area_id'], 'locationId'=>(string)$row['ubicacion_id'],
            'active'=>$row['vigente'] !== null, 'equipmentVersion'=>$row['actualizado_en'],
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
            'identifierLabel'=>$context['identifierLabel'], 'identifier'=>$context['identifiers'][$match], 'date'=>$input['date'],
            'accessories'=>$input['accessories'],'condition'=>$input['condition'],'damage'=>$input['damage'],'backup'=>$input['backup'],
            'completeness'=>$input['completeness'],
            'handover'=>$handover,
        ];
        if (isset($input['valuation'])) {
            if ($input['completeness'] !== 'INCOMPLETO') {
                throw new HttpFailure(400,'Registra un valor solo cuando haya faltantes.');
            }
            $data['valuation'] = $input['valuation'];
        }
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

    private function finishReturn(UserId $actor, EntityId $assignment, array $context, array $draft, array $input, string $requestId): void
    {
        if (!$draft['printed']) { throw new HttpFailure(409,'Abre el comprobante de esta revisión para imprimirlo antes de registrar la recepción.'); }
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
                if (!$draft['printed']) {
                    $this->query('UPDATE activos_devoluciones SET impresion_en=UTC_TIMESTAMP(6) WHERE asignacion_id=?',[$assignment->value]);
                    $this->changeAudit('DEVOLUCION_COMPROBANTE_ABIERTO','activos_devoluciones',$assignment->value,$actor,null,
                        ['version'=>$draft['version']],$requestId,$context['equipmentId']);
                }
            } else {
                $this->finishReturn($actor,$assignment,$context,$draft,$input,$requestId);
                $context['active'] = false;
            }
            return $context + ['draft'=>$this->loadReturnDraft($assignment,true)];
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
    if ($action === 'prepare') {
        exactFields($body,['version','identityConfirmed','responsibleId','identifier','date','accessories','condition','damage','backup',
            ...(array_key_exists('completeness',$body)?['completeness']:[]),
            ...(array_key_exists('valuation',$body)?['valuation']:[]),
            ...(array_key_exists('handover',$body)?['handover']:[])]);
        if ($body['identityConfirmed'] !== true) { throw new HttpFailure(400,'Confirma la identidad de quien devuelve el equipo.'); }
        $input = [
            'version'=>$body['version'] === null ? null : dataVersion($body['version']),
            'responsibleId'=>EntityId::parse($body['responsibleId'])->value,
            'identifier'=>dataText($body['identifier'],100), 'date'=>operationalDate($body['date']),
            'accessories'=>dataText($body['accessories'],750,true),
            'condition'=>assetChoice($body['condition'],['BUENO','DESGASTE','DANADO'],'Selecciona el estado físico.'),
            'damage'=>dataText($body['damage'],750,true),'backup'=>optionalText($body['backup'],500,true),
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
    } elseif ($action === 'complete') {
        exactFields($body,$pdf === null ? ['version','printed','deliveredBy','receivedBy','evidence'] : ['version','printed','deliveredBy','receivedBy']);
        if ($body['printed'] !== true) { throw new HttpFailure(400,'Confirma que imprimiste el comprobante.'); }
        $input = ['version'=>dataVersion($body['version']),'deliveredBy'=>dataText($body['deliveredBy'],180),
            'receivedBy'=>dataText($body['receivedBy'],180),
            'evidence'=>$pdf === null ? dataText($body['evidence'],500) : 'Acta de devolución firmada (PDF)'];
        if ($pdf !== null) {
            validEvidencePdf($pdf);
            $input['pdf'] = $pdf;
        }
    } else {
        exactFields($body,['version']);
        $input = ['version'=>dataVersion($body['version'])];
    }
    return [200,$repo->updateReturn($actor,$assignment,$action,$input,$requestId)];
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
