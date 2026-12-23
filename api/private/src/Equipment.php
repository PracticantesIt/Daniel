<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/EquipmentReports.php';
require_once __DIR__ . '/EquipmentInputs.php';
require_once __DIR__ . '/EquipmentQueries.php';
require_once __DIR__ . '/EquipmentAssignments.php';

interface EquipmentRepository extends EquipmentReportRepository
{
    public function equipmentPage(array $query): array;
    public function equipment(EntityId $id): EquipmentRecord;
    public function equipmentOptions(?EquipmentType $type = null): array;
    public function equipmentResponsibles(?string $search = null, ?EntityId $id = null): array;
    public function dashboard(): array;
    public function saveEquipment(UserId $actor, ?EntityId $id, EquipmentInput $input, string $requestId): array;
    public function retireEquipment(UserId $actor, EntityId $id, array $input, string $requestId): EquipmentRecord;
    public function recordLabel(UserId $actor, EntityId $id, array $label, string $requestId): void;
}
trait ManagesEquipment
{
    use ReadsEquipmentReports;
    use QueriesEquipment;
    use AssignsEquipment;

    private bool $identitySchema = false;
    private ?bool $equipmentPurchaseSchema = null;

    private function hasEquipmentPurchaseSchema(): bool
    {
        return $this->equipmentPurchaseSchema ??= (bool)$this->query("SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='equipos' AND COLUMN_NAME='fecha_compra'")->fetchColumn();
    }

    private function hasIdentitySchema(): bool
    {
        return $this->identitySchema || ($this->identitySchema = (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='responsables' AND COLUMN_NAME IN ('numero_nomina','area_origen_id')")->fetchColumn() === 2);
    }

    /** Nombra qué identidad (código, serial o IMEI) pertenece a otro equipo para que el aviso sea accionable. */
    private function identityConflictMessage(EquipmentInput $input, ?EntityId $target): string
    {
        $owners=[];
        $lookups=['El código de inventario'=>['SELECT e.id FROM equipos e WHERE e.codigo_inventario=?',$input->code],
            'El serial'=>['SELECT e.id FROM equipos e WHERE e.numero_serie=?',$input->serial]];
        foreach ($input->imeis as $imei) { $lookups['El IMEI '.$imei['value']]=['SELECT i.equipo_id FROM equipo_imeis i WHERE i.imei=?',$imei['value']]; }
        foreach ($lookups as $label=>[$sql,$value]) {
            if ($value===null) { continue; }
            $found=$this->query($sql,[$value])->fetchColumn();
            if ($found!==false) { $owners[$label]=(string)$found; }
        }
        if (count(array_unique($owners))>1 || ($target!==null && $owners!==[] && count(array_filter($owners,static fn(string $id): bool => $id!==$target->value))>0)) {
            $other=$target===null ? array_keys($owners) : array_keys(array_filter($owners,static fn(string $id): bool => $id!==$target->value));
            $other=array_map(static fn(string $label,int $i): string => $i===0 ? $label : lcfirst($label),$other,array_keys($other));
            $joined=implode(' y ',$other);
            return $target===null ? $joined.' pertenecen a equipos distintos. Revisa los datos; no se unieron los registros.'
                : $joined.' ya está'.(count($other)>1?'n':'').' registrado'.(count($other)>1?'s':'').' en otro equipo. Revisa los datos; no se unieron los registros.';
        }
        return 'El serial, IMEI o código corresponde a equipos distintos. Revisa sus identidades; no se unieron los registros.';
    }
    private function matchingEquipment(EquipmentInput $input, ?EntityId $target): ?string
    {
        $conditions=[]; $params=[];
        foreach (['numero_serie'=>$input->serial,'codigo_inventario'=>$input->code] as $column=>$value) { if ($value!==null) { $conditions[]='e.'.$column.'=?'; $params[]=$value; } }
        if ($target!==null) { $conditions[]='e.id=?'; $params[]=$target->value; }
        foreach ($input->imeis as $imei) { $conditions[]='EXISTS (SELECT 1 FROM equipo_imeis i WHERE i.equipo_id=e.id AND i.imei=?)'; $params[]=$imei['value']; }
        if ($conditions===[]) { return null; }
        $matches=$this->query('SELECT e.id FROM equipos e WHERE '.implode(' OR ',$conditions).' ORDER BY e.id FOR UPDATE',$params)->fetchAll(\PDO::FETCH_COLUMN);
        if (count($matches)>1 || $target!==null && count($matches)===1 && (string)$matches[0]!==$target->value) {
            throw new HttpFailure(409,$this->identityConflictMessage($input,$target));
        }
        return $matches===[]?null:(string)$matches[0];
    }
    public function saveEquipment(UserId $actor, ?EntityId $target, EquipmentInput $input, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$target,$input,$requestId): array {
            $this->lockInventory(); $this->lockEditor($actor);
            if ($target!==null) { $before=$this->equipment($target); if ($before->version()!==$input->version) { throw new HttpFailure(409,'El equipo cambió. Recarga la lista antes de guardar.'); } }
            $id=$this->matchingEquipment($input,$target); $created=$id===null;
            $before=$id===null?null:$this->equipment(new EntityId($id)); $old=$before?->jsonSerialize();
            $isIntake = $created && $this->hasEquipmentPurchaseSchema();
            if ($input->purchaseDate !== null && !$this->hasEquipmentPurchaseSchema()) {
                throw new HttpFailure(503,'Aplica 019_compras_instalaciones.sql para registrar la compra.');
            }
            if (!$created && $target === null && ($input->purchaseDate !== null || ($old['purchaseDate'] ?? null) !== null)) {
                throw new HttpFailure(409,'El serial o IMEI ya está registrado. Busca el equipo para trabajar con su ficha.');
            }
            if (!$created && $input->purchaseDate !== null && $input->purchaseDate !== ($old['purchaseDate'] ?? null)) {
                throw new HttpFailure(409,'La fecha de compra del equipo queda fija después del alta.');
            }
            $model=$this->query('SELECT m.activo,t.codigo FROM modelos m JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE m.id=?',[$input->modelId->value])->fetch();
            if (!$model || $model['codigo']!==$input->type->value || !$model['activo'] && ($old['modelId']??null)!==$input->modelId->value) { throw new HttpFailure(400,'Selecciona un modelo activo del tipo de equipo actual.'); }
            $state=$this->query('SELECT codigo FROM estados_equipo WHERE id=?',[$input->stateId->value])->fetchColumn();
            if ($state===false) { throw new HttpFailure(400,'Estado no disponible.'); }
            if ($isIntake) {
                $today = (new \DateTimeImmutable('today',new \DateTimeZone('America/Mexico_City')))->format('Y-m-d');
                if ($input->purchaseDate === null || $input->purchaseDate > $today) {
                    throw new HttpFailure(400,'Captura una fecha de compra válida que no sea posterior a hoy.');
                }
                if ($state !== 'ALMACEN' || $input->destination !== null || $input->parentId !== null || $input->line !== null) {
                    throw new HttpFailure(400,'Registra la compra en Almacén y asigna el equipo después del alta.');
                }
                if ($input->type !== EquipmentType::Other && $input->serial === null) {
                    throw new HttpFailure(400,'Captura el número de serie del fabricante.');
                }
                if ($input->type === EquipmentType::Phone && $input->imeis === []) {
                    throw new HttpFailure(400,'Captura el IMEI del teléfono.');
                }
            }
            $purchaseLocked = ($old['purchaseDate'] ?? null) !== null;
            if ($purchaseLocked && (
                $input->modelId->value !== $old['modelId'] || $input->serial !== $old['serial']
                || ($input->code !== null && $input->code !== $old['code'])
                || array_column($input->imeis,'value','slot') != array_column($old['imeis'],'value','slot')
            )) {
                throw new HttpFailure(409,'El modelo, el código, el serial y los IMEI quedan fijos después del alta de compra.');
            }
            if ($state==='BAJA' && ($old['stateCode'] ?? null)!=='BAJA') {
                throw new HttpFailure(409,'Usa Baja segura para registrar autorización, manejo de información y disposición.');
            }
            $preserve=$target===null && !$created;
            $serial=$input->serial ?? ($preserve?$old['serial']:null);
            $hostname=$input->hostname ?? ($preserve?$old['hostname']:null);
            $description=$input->description ?? ($preserve?$old['description']:null);
            $notes=$input->notes ?? ($preserve?$old['notes']:null);
            if ($created) {
                $followupSchema = (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='equipos' AND COLUMN_NAME='etapa_seguimiento'")->fetchColumn();
                if ($followupSchema !== 1) {
                    throw new HttpFailure(503,'Aplica 011_seguimiento_licencias.sql antes de registrar equipos nuevos.');
                }
                $code=$input->code??'INV-'.strtoupper(bin2hex(random_bytes(8)));
                $purchaseColumn = $isIntake ? ',fecha_compra' : '';
                $purchaseValue = $isIntake ? ',?' : '';
                $this->query("INSERT INTO equipos (codigo_inventario,numero_serie,modelo_id,estado_id,nombre_equipo,descripcion,observaciones,creado_por,etapa_seguimiento$purchaseColumn)
                    VALUES (?,?,?,?,?,?,?,?,'NUEVO'$purchaseValue)",[$code,$serial,$input->modelId->value,$input->stateId->value,
                        $hostname,$description,$notes,$actor->value,...($isIntake ? [$input->purchaseDate] : [])]);
                $id=$this->connection()->lastInsertId();
            } else {
                $code=$target===null?$old['code']:($input->code??$old['code']);
                $this->query('UPDATE equipos SET codigo_inventario=?,numero_serie=?,modelo_id=?,estado_id=?,nombre_equipo=?,descripcion=?,observaciones=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$code,$serial,$input->modelId->value,$input->stateId->value,$hostname,$description,$notes,$id]);
            }
            $imeis=$input->imeis;
            if ($preserve) {
                $values=array_column($imeis,'value');
                if (count($values)===1 && in_array($values[0],array_column($old['imeis'],'value'),true)) {
                    $imeis=$old['imeis'];
                }
                $slots=array_column($imeis,'slot'); $values=array_column($imeis,'value');
                foreach ($old['imeis'] as $imei) { if (!in_array($imei['slot'],$slots,true) && !in_array($imei['value'],$values,true)) { $imeis[]=$imei; } }
            }
            if (!$purchaseLocked) {
                $this->query('DELETE FROM equipo_imeis WHERE equipo_id=?',[$id]);
                foreach ($imeis as $imei) { $this->query('INSERT INTO equipo_imeis (imei,equipo_id,ranura) VALUES (?,?,?)',[$imei['value'],$id,$imei['slot']]); }
            }
            $destination=$input->destination;
            $returner = null;
            if ($destination !== null && (($destination->areaId === null) !== ($destination->locationId === null))) {
                throw new HttpFailure(400,'Selecciona tanto el área como la ubicación, o deja ambos campos vacíos.');
            }
            if ($state==='ALMACEN') {
                if ($destination!==null) {
                    if ($destination->responsibles !== null && $destination->responsibles !== []) {
                        throw new HttpFailure(400,'En almacén registra solo la persona que entregó el equipo.');
                    }
                    $returner = $this->warehouseReturner($destination);
                    $destination = $destination->areaId === null
                        ? null : new Destination($destination->areaId,$destination->locationId,null,null);
                } elseif ($preserve && isset($old['areaId'],$old['locationId'])) {
                    $destination = new Destination(new EntityId($old['areaId']),new EntityId($old['locationId']),null,null);
                }
            } elseif ($destination !== null && $destination->areaId === null) {
                throw new HttpFailure(400,'Selecciona un área y una ubicación para la asignación.');
            }
            $reassigned=false;
            if ($state==='BAJA' || $state==='ALMACEN' || !$preserve || $destination!==null) {
                $reassigned=$this->updateDestination($id,$state==='BAJA'?null:$destination,$actor,$requestId);
            }
            if ($state==='BAJA' || !$preserve || $input->line!==null) { $this->updateLine($id,$state==='BAJA'?null:$input->line,$actor,$requestId); }
            if ($state==='BAJA' || !$preserve || $input->parentId!==null) { $this->updateParent($id,$state==='BAJA'?null:$input->parentId,$actor,$requestId); }
            if ($state==='BAJA') { $this->closeChildren($id,$actor,$requestId); }
            if ($returner !== null) {
                $previous = ['responsibleId'=>$old['warehouseReturnerId'] ?? null,'name'=>$old['warehouseReturner'] ?? null];
                if (($old['stateCode'] ?? null) !== 'ALMACEN' || $previous !== $returner) {
                    $this->changeAudit('ENTREGA_ALMACEN_REGISTRADA','equipos',$id,$actor,$previous,$returner,$requestId,$id);
                }
            }
            $after=$this->equipment(new EntityId($id));
            $this->changeAudit($created?'EQUIPO_CREADO':'EQUIPO_ACTUALIZADO','equipos',$id,$actor,$before,$after,$requestId,$id,$preserve?'Coincidencia de código, serial o IMEI: actualización de la misma unidad.':null);
            return ['item'=>$after,'created'=>$created,'reassigned'=>$reassigned];
        });
    }
    public function retireEquipment(UserId $actor, EntityId $id, array $input, string $requestId): EquipmentRecord
    {
        $this->requireOperationalSchema();
        return $this->transaction(function () use ($actor,$id,$input,$requestId): EquipmentRecord {
            $this->lockInventory();
            $this->lockEditor($actor);
            $before=$this->equipment($id);
            $details = $input['details'];
            $existing = $this->query("SELECT m.fecha,m.resultado,m.evidencia,m.detalle,m.baja_detalle FROM activos_movimientos m
                JOIN activos_control c ON c.id=m.activo_id WHERE c.equipo_id=? AND m.tipo='DISPOSICION' AND m.baja_detalle IS NOT NULL
                ORDER BY m.id DESC LIMIT 1 FOR UPDATE",[$id->value])->fetch();
            if ($before->jsonSerialize()['stateCode']==='BAJA' && $existing) {
                if ($existing['fecha']===$input['date'] && $existing['resultado']===$input['outcome']
                    && $existing['evidencia']===$input['evidence'] && $existing['detalle']===$input['reason']
                    && json_decode($existing['baja_detalle'],true,8,JSON_THROW_ON_ERROR)===$details) { return $before; }
                throw new HttpFailure(409,'La baja segura ya está documentada. Consulta sus movimientos.');
            }
            if ($before->version()!==$input['version']) { throw new HttpFailure(409,'El equipo cambió. Abre de nuevo la baja segura.'); }
            $state=$this->query("SELECT id FROM estados_equipo WHERE codigo='BAJA'")->fetchColumn();
            if ($state===false) { throw new \RuntimeException('RETIRED_STATE_MISSING'); }
            $this->query('UPDATE equipos SET estado_id=?,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$state,$id->value]);
            $this->updateDestination($id->value,null,$actor,$requestId); $this->updateLine($id->value,null,$actor,$requestId); $this->updateParent($id->value,null,$actor,$requestId);
            $this->closeChildren($id->value,$actor,$requestId);
            $after=$this->equipment($id);
            $this->changeAudit('EQUIPO_BAJA','equipos',$id->value,$actor,$before,$after,$requestId,$id->value,$input['reason']);
            $this->recordAssetMovement($actor,'equipo',$id,[
                'type'=>'DISPOSICION','date'=>$input['date'],'outcome'=>$input['outcome'],'detail'=>$input['reason'],
                'evidence'=>$input['evidence'],'vendor'=>null,'approvedBy'=>$details['authorizedBy'],'controls'=>null,
                'assignmentId'=>null,'version'=>null,'disposal'=>$details,
            ],$requestId);
            return $after;
        });
    }

    public function recordLabel(UserId $actor, EntityId $id, array $label, string $requestId): void
    {
        $this->transaction(function () use ($actor,$id,$label,$requestId): void {
            $this->lockEditor($actor);
            $item = $this->equipment($id)->jsonSerialize();
            if ($label['responsibleId'] !== null && !in_array($label['responsibleId'],array_column($item['responsibles'],'id'),true)) {
                throw new HttpFailure(409,'El responsable de la etiqueta ya no está asignado a este equipo.');
            }
            $this->changeAudit('ETIQUETA_ZEBRA_ENVIADA','equipos',$id->value,$actor,null,
                ['equipmentId'=>$id->value,'model'=>$item['model']]+$label,$requestId,$id->value);
        });
    }
}
function handleEquipment(string $method, string $path, array $query, array $body, EquipmentRepository $repo, UserId $actor, string $requestId): array
{
    if ($method==='GET' && $path==='/dashboard') { return [200,$repo->dashboard()]; }
    if ($method==='GET' && $path==='/equipment/options') {
        queryFields($query,['type']);
        $type = isset($query['type']) ? EquipmentType::tryFrom(queryText($query,'type',20)) : null;
        if (isset($query['type']) && $type === null) { throw new HttpFailure(400,'Tipo de equipo inválido.'); }
        return [200,$repo->equipmentOptions($type)];
    }
    if ($method==='GET' && $path==='/equipment/responsibles') {
        queryFields($query,['q','id']);
        $id = isset($query['id']) ? EntityId::parse($query['id']) : null;
        return [200,$repo->equipmentResponsibles(queryText($query,'q',260),$id)];
    }
    if ($method==='GET' && $path==='/equipment') { return [200,$repo->equipmentPage($query)]; }
    if ($method==='GET' && preg_match('#^/equipment/reports/(purchases|phones|payroll|value)$#D',$path,$report)) {
        return [200,$repo->equipmentReport($report[1],$query)];
    }
    if ($method==='GET' && preg_match('#^/equipment/([1-9][0-9]{0,19})/delivery-label$#D',$path,$label)) {
        queryFields($query,['assignmentId']);
        return [200,$repo->equipmentLabelDelivery(new EntityId($label[1]),EntityId::optional($query['assignmentId'] ?? null))];
    }
    if ($method==='POST' && $path==='/equipment') { $result=$repo->saveEquipment($actor,null,EquipmentInput::parse($body,false),$requestId); return [$result['created']?201:200,$result]; }
    if (preg_match('#^/equipment/([^/]+)$#D',$path,$m)) {
        $id=new EntityId($m[1]);
        if ($method==='GET') { return [200,$repo->equipment($id)]; }
        if ($method==='PATCH') { return [200,$repo->saveEquipment($actor,$id,EquipmentInput::parse($body,true),$requestId)]; }
    }
    if ($method==='POST' && preg_match('#^/equipment/([^/]+)/retire$#D',$path,$m)) {
        return [200,$repo->retireEquipment($actor,new EntityId($m[1]),secureDisposalInput($body),$requestId)];
    }
    if ($method==='POST' && preg_match('#^/equipment/([1-9][0-9]{0,19})/label$#D',$path,$m)) {
        queryFields($query,[]);
        exactFields($body,['kind','responsibleId','line','serial']);
        $label = [
            'kind'=>assetChoice($body['kind'],['inventory','line'],'Formato de etiqueta inválido.'),
            'responsibleId'=>EntityId::optional($body['responsibleId'])?->value,
            'line'=>optionalText($body['line'],24),
            'serial'=>optionalText($body['serial'],100),
        ];
        $repo->recordLabel($actor,new EntityId($m[1]),$label,$requestId);
        return [204,null];
    }
    throw new HttpFailure(404,'Recurso no encontrado.');
}
