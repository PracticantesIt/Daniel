<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Responsables, destino, línea y equipo principal que se actualizan al guardar un equipo. */
trait AssignsEquipment
{
    private function resolveResponsibleName(string $name, ?string $areaId, bool $create = true): ?string
    {
        $matches=$this->query(
            "SELECT r.id,EXISTS(SELECT 1 FROM asignaciones a WHERE a.responsable_id=r.id AND a.area_id=?) AS en_area
             FROM responsables r WHERE r.nombre=? AND r.activo=1 AND r.tipo='PERSONA' ORDER BY r.id FOR UPDATE",
            [$areaId,$name]
        )->fetchAll();
        if (count($matches)===1) { return (string)$matches[0]['id']; }
        if ($matches!==[]) {
            $inArea=array_values(array_filter($matches,static fn(array $row): bool => (bool)$row['en_area']));
            if (count($inArea)===1) { return (string)$inArea[0]['id']; }
            throw new HttpFailure(409,'Hay varios responsables con ese nombre. Selecciona la persona correcta en la lista.');
        }
        if (!$create) { return null; }
        $this->query('INSERT INTO responsables (codigo,tipo,nombre) VALUES (?, ?, ?)',
            ['RESP-'.strtoupper(bin2hex(random_bytes(8))),'PERSONA',$name]);
        return (string)$this->connection()->lastInsertId();
    }

    private function warehouseReturner(Destination $destination): array
    {
        $responsible = $this->resolveAssignmentPerson([
            'id'=>$destination->responsibleId,'name'=>$destination->responsibleName,'payroll'=>$destination->payroll,
        ],$destination->areaId?->value,[],false);
        if ($responsible === null) { return ['responsibleId'=>null,'name'=>null]; }
        $row = $this->query('SELECT nombre FROM responsables WHERE id=? AND activo=1',[$responsible])->fetch();
        if (!$row) { throw new HttpFailure(400,'Responsable no disponible.'); }
        return ['responsibleId'=>$responsible,'name'=>$row['nombre']];
    }

    private function resolveAssignmentPerson(array $person, ?string $area, array $unchanged = [], bool $assigning = true): ?string
    {
        $id = $person['id']?->value;
        $name = $person['name'];
        $payroll = $person['payroll'] ?? null;
        if (!$this->hasIdentitySchema()) {
            if ($payroll !== null) { throw new HttpFailure(503,'Aplica 018_identidad_resguardos.sql para registrar la nómina.'); }
            if ($id !== null && !$this->query('SELECT id FROM responsables WHERE id=? AND activo=1',[$id])->fetchColumn()) {
                throw new HttpFailure(400,'Responsable no disponible.');
            }
            return $id ?? ($name === null ? null : $this->resolveResponsibleName($name,$area));
        }
        if ($payroll !== null) {
            $owner = $this->query('SELECT id,nombre,activo FROM responsables WHERE numero_nomina=? FOR UPDATE',[$payroll])->fetch();
            if ($owner) {
                $sameName = $name !== null && (bool)$this->query('SELECT 1 FROM responsables WHERE id=? AND nombre=?',[$owner['id'],$name])->fetchColumn();
                if (!$owner['activo'] || ($id !== null ? $id !== (string)$owner['id'] : !$sameName)) {
                    throw new HttpFailure(409,'Esa nómina pertenece a otro responsable. Revisa la persona y la nómina.');
                }
                $id = (string)$owner['id'];
            }
        }
        if ($id === null && $name !== null) {
            $id = $this->resolveResponsibleName($name,$area,$payroll !== null);
            if ($id === null) { throw new HttpFailure(400,'Captura la nómina de cada responsable nuevo.'); }
        }
        if ($id === null) { return null; }
        $current = $this->query('SELECT tipo,numero_nomina FROM responsables WHERE id=? AND activo=1 FOR UPDATE',[$id])->fetch();
        if (!$current) { throw new HttpFailure(400,'Responsable no disponible.'); }
        if ($payroll !== null && ($current['tipo'] !== 'PERSONA' || $current['numero_nomina'] !== null && $current['numero_nomina'] !== $payroll)) {
            throw new HttpFailure(409,'El responsable seleccionado tiene otra nómina o no corresponde a una persona.');
        }
        if ($assigning && $current['tipo'] === 'PERSONA' && $current['numero_nomina'] === null && $payroll === null && !isset($unchanged[$id])) {
            throw new HttpFailure(400,'Captura la nómina de cada responsable para guardar la asignación.');
        }
        $this->query('UPDATE responsables SET numero_nomina=COALESCE(numero_nomina,?),
            area_origen_id=COALESCE(area_origen_id,(SELECT a.area_id FROM asignaciones a WHERE a.responsable_id=?
              ORDER BY a.iniciada_en,a.id LIMIT 1),?) WHERE id=?',[$payroll,$id,$area,$id]);
        return $id;
    }

    /** $keepCatalog: el destino es el área y la ubicación que el equipo ya tenía (p. ej. al devolverlo), aunque se hayan desactivado después. */
    private function updateDestination(string $id, ?Destination $destination, UserId $actor, string $requestId, bool $keepCatalog = false): bool
    {
        $current=$this->query('SELECT a.*,ar.nombre AS area_nombre FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
            WHERE a.equipo_id=? AND a.vigente=1 ORDER BY a.responsable_id IS NULL,a.id FOR UPDATE',[$id])->fetchAll();
        if ($destination===null && $current===[]) { return false; }
        $targets=[];
        if ($destination!==null) {
            foreach (['areas'=>$destination->areaId,'ubicaciones'=>$destination->locationId] as $table=>$lookup) {
                $option=$this->query('SELECT activo,nombre FROM '.$table.' WHERE id=?',[$lookup->value])->fetch();
                $same=$current!==[] && (string)$current[0][$table==='areas'?'area_id':'ubicacion_id']===$lookup->value;
                if (!$option || !$option['activo'] && !$same && !$keepCatalog) { throw new HttpFailure(400,'Selecciona un área y una ubicación activas.'); }
                if ($table === 'areas') { $areaName = $option['nombre']; }
            }
            $people=$destination->responsibles ?? [['id'=>$destination->responsibleId,'name'=>$destination->responsibleName,'payroll'=>$destination->payroll]];
            $unchanged=[];
            foreach ($current as $row) {
                if ($row['responsable_id'] !== null && (string)$row['area_id'] === $destination->areaId->value
                    && (string)$row['ubicacion_id'] === $destination->locationId->value) {
                    $unchanged[$row['responsable_id']]=true;
                }
            }
            foreach ($people as $person) {
                $responsible=$this->resolveAssignmentPerson($person,$destination->areaId->value,$unchanged);
                $key=$responsible ?? '0';
                if (array_key_exists($key,$targets)) { throw new HttpFailure(400,'Una persona no puede repetirse en la asignación.'); }
                $targets[$key]=$responsible;
            }
            if ($targets===[]) { $targets['0']=null; }
            if (count($targets)>1 && array_key_exists('0',$targets)) { throw new HttpFailure(400,'Revisa la lista de responsables.'); }
            if (count($targets)>1 && !$this->query("SELECT 1 FROM information_schema.STATISTICS
                WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='asignaciones' AND INDEX_NAME='uq_equipo_responsable_vigente' LIMIT 1")->fetchColumn()) {
                throw new HttpFailure(503,'Importa 013_responsables_compartidos.sql para asignar varias personas.');
            }
            if (count($current)>1 && $destination->responsibles===null &&
                ($destination->responsibleId!==null || $destination->responsibleName!==null)) {
                $first=$current[0];
                if (count($targets)===1 && array_key_exists((string)$first['responsable_id'],$targets) &&
                    (string)$first['area_id']===$destination->areaId->value && (string)$first['ubicacion_id']===$destination->locationId->value) {
                    return false;
                }
                throw new HttpFailure(409,'El equipo tiene responsables compartidos. Actualiza la página antes de cambiar su asignación.');
            }
        }
        $close=[];
        foreach ($current as $row) {
            $key=$row['responsable_id']===null?'0':(string)$row['responsable_id'];
            if ($destination!==null && array_key_exists($key,$targets) &&
                (string)$row['area_id']===$destination->areaId->value && (string)$row['ubicacion_id']===$destination->locationId->value) {
                unset($targets[$key]);
            } else { $close[]=$row; }
        }
        if ($close===[] && $targets===[]) { return false; }
        $when=$this->query('SELECT GREATEST(UTC_TIMESTAMP(6), COALESCE(MAX(iniciada_en), UTC_TIMESTAMP(6))) FROM asignaciones WHERE equipo_id=? AND vigente=1',[$id])->fetchColumn();
        foreach ($close as $row) {
            $this->query('UPDATE asignaciones SET finalizada_en=?,cerrado_por=? WHERE id=? AND vigente=1',[$when,$actor->value,$row['id']]);
        }
        $opened=[];
        foreach ($targets as $responsible) {
            $this->query('INSERT INTO asignaciones (equipo_id,responsable_id,area_id,ubicacion_id,iniciada_en,entregado_por) VALUES (?,?,?,?,?,?)',[$id,$responsible,$destination->areaId->value,$destination->locationId->value,$when,$actor->value]);
            $opened[]=['id'=>(string)$this->connection()->lastInsertId(),'data'=>[
                'responsibleId'=>$responsible,'areaId'=>$destination->areaId->value,'areaName'=>$areaName,'locationId'=>$destination->locationId->value]];
        }
        $snapshot=static fn(array $row):array=>['responsibleId'=>$row['responsable_id']===null?null:(string)$row['responsable_id'],
            'areaId'=>(string)$row['area_id'],'areaName'=>$row['area_nombre'],'locationId'=>(string)$row['ubicacion_id']];
        if (count($close)===1 && count($opened)===1) {
            $this->changeAudit('ASIGNACION_CAMBIADA','asignaciones',$opened[0]['id'],$actor,$snapshot($close[0]),$opened[0]['data'],$requestId,$id);
        } else {
            $closedByPerson = [];
            foreach ($close as $index => $row) { $closedByPerson[$row['responsable_id'] ?? 0] = $index; }
            foreach ($opened as $index => $row) {
                $oldIndex = $closedByPerson[$row['data']['responsibleId'] ?? 0] ?? null;
                if ($oldIndex === null) { continue; }
                $this->changeAudit('ASIGNACION_CAMBIADA','asignaciones',$row['id'],$actor,$snapshot($close[$oldIndex]),$row['data'],$requestId,$id);
                unset($close[$oldIndex],$opened[$index]);
            }
            foreach ($close as $row) {
                $this->changeAudit('ASIGNACION_CERRADA','asignaciones',(string)$row['id'],$actor,$snapshot($row),null,$requestId,$id);
            }
            foreach ($opened as $row) {
                $this->changeAudit('ASIGNACION_CAMBIADA','asignaciones',$row['id'],$actor,null,$row['data'],$requestId,$id);
            }
        }
        return true;
    }

    private function closeDestinationAssignment(string $equipment, string $assignment, UserId $actor, string $requestId): void
    {
        $row=$this->query('SELECT a.*,ar.nombre AS area_nombre FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
            WHERE a.id=? AND a.equipo_id=? AND a.vigente=1 FOR UPDATE',[$assignment,$equipment])->fetch();
        if (!$row) { throw new HttpFailure(409,'La asignación de esta persona ya cambió.'); }
        $this->query('UPDATE asignaciones SET finalizada_en=GREATEST(UTC_TIMESTAMP(6),iniciada_en),cerrado_por=? WHERE id=?',
            [$actor->value,$assignment]);
        $this->changeAudit('ASIGNACION_CERRADA','asignaciones',$assignment,$actor,
            ['responsibleId'=>$row['responsable_id']===null?null:(string)$row['responsable_id'],
                'areaId'=>(string)$row['area_id'],'areaName'=>$row['area_nombre'],'locationId'=>(string)$row['ubicacion_id']],null,$requestId,$equipment);
    }

    private function updateLine(string $id, ?string $number, UserId $actor, string $requestId): void
    {
        $current=$this->query('SELECT el.id,el.linea_id,l.numero_e164 FROM equipo_lineas el JOIN lineas_telefonicas l ON l.id=el.linea_id WHERE el.equipo_id=? AND el.vigente=1 AND el.ranura=1',[$id])->fetch() ?: null;
        if (($current['numero_e164']??null)===$number) { return; }
        $this->query('UPDATE equipo_lineas SET finalizada_en=GREATEST(UTC_TIMESTAMP(6),iniciada_en) WHERE equipo_id=? AND vigente=1 AND ranura=1',[$id]);
        $other=null;
        if ($number!==null) {
            $this->query('INSERT INTO lineas_telefonicas (numero_e164) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',[$number]);
            $line=(string)$this->query('SELECT id FROM lineas_telefonicas WHERE numero_e164=?',[$number])->fetchColumn();
            $other=$this->query('SELECT equipo_id FROM equipo_lineas WHERE linea_id=? AND vigente=1',[$line])->fetchColumn();
            $this->query('UPDATE equipo_lineas SET finalizada_en=GREATEST(UTC_TIMESTAMP(6),iniciada_en) WHERE linea_id=? AND vigente=1',[$line]);
            $this->query('INSERT INTO equipo_lineas (equipo_id,linea_id,ranura,creado_por) VALUES (?,?,1,?)',[$id,$line,$actor->value]);
            if ($other!==false && (string)$other!==$id) {
                $this->query('UPDATE equipos SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[(string)$other]);
                $this->changeAudit('LINEA_RETIRADA','equipos',(string)$other,$actor,['line'=>$number],null,$requestId,(string)$other,'Línea transferida a otro equipo.');
            }
        }
        $this->changeAudit('LINEA_CAMBIADA','equipos',$id,$actor,['line'=>$current['numero_e164']??null],['line'=>$number],$requestId,$id);
    }

    private function updateParent(string $id, ?EntityId $parent, UserId $actor, string $requestId): void
    {
        $current=$this->query('SELECT equipo_padre_id FROM equipo_componentes WHERE equipo_hijo_id=? AND vigente=1',[$id])->fetchColumn();
        if (($current===false?null:(string)$current)===($parent?->value)) { return; }
        if ($parent!==null) {
            if ($parent->value===$id) { throw new HttpFailure(400,'Un equipo no puede ser su propio accesorio.'); }
            $valid=$this->query("SELECT e.id FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN estados_equipo s ON s.id=e.estado_id WHERE e.id=? AND t.codigo IN ('LAPTOP','PC') AND s.codigo<>'BAJA'",[$parent->value])->fetchColumn();
            if ($valid===false) { throw new HttpFailure(400,'Selecciona una laptop o PC vigente como equipo principal.'); }
        }
        $this->query('UPDATE equipo_componentes SET finalizada_en=GREATEST(UTC_TIMESTAMP(6),iniciada_en) WHERE equipo_hijo_id=? AND vigente=1',[$id]);
        if ($parent!==null) { $this->query('INSERT INTO equipo_componentes (equipo_padre_id,equipo_hijo_id,creado_por) VALUES (?,?,?)',[$parent->value,$id,$actor->value]); }
        $this->changeAudit('ACCESORIO_CAMBIADO','equipos',$id,$actor,['parentId'=>$current===false?null:(string)$current],['parentId'=>$parent?->value],$requestId,$id);
    }

    private function closeChildren(string $id, UserId $actor, string $requestId): void
    {
        $children=$this->query('SELECT equipo_hijo_id FROM equipo_componentes WHERE equipo_padre_id=? AND vigente=1',[$id])->fetchAll(\PDO::FETCH_COLUMN);
        foreach ($children as $child) {
            $this->query('UPDATE equipos SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[(string)$child]);
            $this->changeAudit('VINCULO_CERRADO','equipos',(string)$child,$actor,['parentId'=>$id],['parentId'=>null],$requestId,(string)$child,'Baja del equipo principal. El accesorio conserva su estado y asignación.');
        }
        $this->query('UPDATE equipo_componentes SET finalizada_en=GREATEST(UTC_TIMESTAMP(6),iniciada_en) WHERE equipo_padre_id=? AND vigente=1',[$id]);
    }
}
