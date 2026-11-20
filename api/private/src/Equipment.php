<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class Destination
{
    public function __construct(public readonly ?EntityId $areaId, public readonly ?EntityId $locationId,
        public readonly ?EntityId $responsibleId, public readonly ?string $responsibleName) {}
    public static function parse(mixed $value): ?self
    {
        if ($value === null) { return null; }
        if (!is_object($value)) { throw new HttpFailure(400, 'Destino inválido.'); }
        $data = get_object_vars($value); exactFields($data, ['areaId', 'locationId', 'responsibleId', 'responsibleName']);
        $id = EntityId::optional($data['responsibleId']); $name = optionalText($data['responsibleName'], 180);
        if ($id !== null && $name !== null) { throw new HttpFailure(400, 'Selecciona un responsable existente o escribe uno nuevo.'); }
        return new self(EntityId::optional($data['areaId']), EntityId::optional($data['locationId']), $id, $name);
    }
}
final class EquipmentInput
{
    /** @param list<array{value:string,slot:int}> $imeis */
    public function __construct(public readonly EquipmentType $type, public readonly ?string $code, public readonly ?string $serial,
        public readonly EntityId $modelId, public readonly EntityId $stateId, public readonly ?string $hostname,
        public readonly ?string $description, public readonly ?string $notes, public readonly array $imeis,
        public readonly ?string $line, public readonly ?Destination $destination, public readonly ?EntityId $parentId, public readonly ?string $version) {}
    public static function parse(array $body, bool $editing): self
    {
        exactFields($body, ['type','code','serial','modelId','stateId','hostname','description','notes','imeis','line','destination','parentId','version']);
        $type = is_string($body['type']) ? EquipmentType::tryFrom($body['type']) : null;
        if ($type === null) { throw new HttpFailure(400, 'Tipo de equipo inválido.'); }
        $code = optionalText($body['code'], 50);
        if ($code !== null && !preg_match('/^[A-Za-z0-9._-]+$/D', $code)) { throw new HttpFailure(400, 'El código admite letras, números, puntos y guiones, sin espacios.'); }
        $serial = optionalText($body['serial'], 100);
        if ($serial !== null) {
            $serial = strtoupper($serial);
            if (!preg_match('/^[\x21-\x7E]+$/D', $serial) || in_array($serial, ['N/A','NA','NULL'], true)) { throw new HttpFailure(400, 'Escribe un serial válido sin espacios o deja el campo vacío.'); }
        }
        if (!is_array($body['imeis']) || !array_is_list($body['imeis']) || count($body['imeis']) > 2) { throw new HttpFailure(400, 'Se admiten hasta dos IMEI por equipo.'); }
        $imeis = []; $slots = []; $values = [];
        foreach ($body['imeis'] as $item) {
            if (!is_object($item)) { throw new HttpFailure(400, 'IMEI inválido.'); }
            $item = get_object_vars($item); exactFields($item, ['value','slot']);
            if (!is_string($item['value']) || !preg_match('/^[0-9]{15}$/D', $item['value']) || !is_int($item['slot']) || !in_array($item['slot'], [1,2], true) || isset($slots[$item['slot']]) || isset($values[$item['value']])) { throw new HttpFailure(400, 'Cada IMEI debe tener 15 dígitos y una ranura distinta.'); }
            $slots[$item['slot']] = true; $values[$item['value']] = true; $imeis[] = $item;
        }
        $line = optionalText($body['line'], 16);
        if ($line !== null && !preg_match('/^\+[1-9][0-9]{1,14}$/D', $line)) { throw new HttpFailure(400, 'Usa el número con prefijo internacional, por ejemplo +524421234567.'); }
        if (!$editing && $body['version'] !== null) { throw new HttpFailure(400, 'Versión inválida.'); }
        $parent = EntityId::optional($body['parentId']);
        if ($parent !== null && $type !== EquipmentType::Other) { throw new HttpFailure(400, 'Solo Otros dispositivos se vincula como accesorio de un equipo principal.'); }
        return new self($type, $code, $serial, EntityId::parse($body['modelId']), EntityId::parse($body['stateId']), optionalText($body['hostname'],100),
            optionalText($body['description'],255), optionalText($body['notes'],10000,true), $imeis, $line, Destination::parse($body['destination']), $parent, $editing ? dataVersion($body['version']) : null);
    }
}
final class EquipmentRecord implements \JsonSerializable
{
    public function __construct(private readonly array $data) {}
    public static function fromRow(array $r): self
    {
        $notes = $r['observaciones'];
        $reportedAccessories = $r['accesorios_informados'] ?? null;
        if ($notes !== null && !array_key_exists('accesorios_informados', $r)) {
            $notes = preg_replace('/^Estado anterior: [0123] \(sin reinterpretar\)\.(?:\r?\n|$)/m', '', $notes);
            if (preg_match('/^Equipo adicional informado:[ \t]*(.+)$/im', $notes, $match)) {
                $reportedAccessories = trim($match[1]);
            }
        }
        $delivery = isset($r['entrega_almacen']) ? json_decode($r['entrega_almacen'], true, 8, JSON_THROW_ON_ERROR) : null;
        return new self(['id'=>(string)$r['id'],'code'=>$r['codigo_inventario'],'serial'=>$r['numero_serie'],'type'=>EquipmentType::from($r['tipo'])->value,
            'modelId'=>(string)$r['modelo_id'],'model'=>$r['modelo'],'brand'=>$r['marca'],'stateId'=>(string)$r['estado_id'],'stateCode'=>$r['estado_codigo'],'stateName'=>$r['estado_nombre'],
            'hostname'=>$r['nombre_equipo'],'description'=>$r['descripcion'],'notes'=>$notes===''?null:$notes,
            'reportedAccessories'=>$reportedAccessories,
            'responsibleId'=>$r['responsable_id']===null?null:(string)$r['responsable_id'],'responsible'=>$r['responsable'],
            'warehouseReturnerId'=>$delivery['responsibleId'] ?? null,'warehouseReturner'=>$delivery['name'] ?? null,
            'areaId'=>$r['area_id']===null?null:(string)$r['area_id'],'area'=>$r['area'],
            'locationId'=>$r['ubicacion_id']===null?null:(string)$r['ubicacion_id'],'location'=>$r['ubicacion'],
            'imeis'=>json_decode($r['imeis'] ?? '[]', true, 8, JSON_THROW_ON_ERROR),'line'=>$r['linea'],
            'parentId'=>$r['padre_id']===null?null:(string)$r['padre_id'],'parentCode'=>$r['padre_codigo'],
            'components'=>json_decode($r['componentes'] ?? '[]', true, 8, JSON_THROW_ON_ERROR),
            'createdAt'=>$r['creado_en'],'version'=>$r['actualizado_en']]);
    }
    public function jsonSerialize(): array { return $this->data; }
    public function id(): string { return $this->data['id']; }
    public function version(): string { return $this->data['version']; }
}
interface EquipmentRepository
{
    public function equipmentPage(array $query): array;
    public function equipment(EntityId $id): EquipmentRecord;
    public function equipmentOptions(): array;
    public function dashboard(): array;
    public function saveEquipment(UserId $actor, ?EntityId $id, EquipmentInput $input, string $requestId): array;
    public function retireEquipment(UserId $actor, EntityId $id, array $input, string $requestId): EquipmentRecord;
}
trait ManagesEquipment
{
    private function equipmentSelect(): string
    {
        return "SELECT e.*, t.codigo AS tipo, m.nombre AS modelo, b.nombre AS marca, s.codigo AS estado_codigo, s.nombre AS estado_nombre,
            a.responsable_id, r.nombre AS responsable, a.area_id, ar.nombre AS area, a.ubicacion_id, u.nombre AS ubicacion,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('value', i.imei, 'slot', i.ranura) ORDER BY i.ranura) FROM equipo_imeis i WHERE i.equipo_id=e.id) AS imeis,
            (SELECT l.numero_e164 FROM equipo_lineas el JOIN lineas_telefonicas l ON l.id=el.linea_id WHERE el.equipo_id=e.id AND el.vigente=1 AND el.ranura=1 LIMIT 1) AS linea,
            (SELECT ev.despues FROM auditoria_eventos ev WHERE ev.equipo_id=e.id AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1) AS entrega_almacen,
            p.equipo_padre_id AS padre_id, padre.codigo_inventario AS padre_codigo,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', CAST(h.id AS CHAR), 'code', h.codigo_inventario, 'model', hm.nombre))
                FROM equipo_componentes c JOIN equipos h ON h.id=c.equipo_hijo_id JOIN modelos hm ON hm.id=h.modelo_id WHERE c.equipo_padre_id=e.id AND c.vigente=1) AS componentes
            FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN marcas b ON b.id=m.marca_id
            JOIN estados_equipo s ON s.id=e.estado_id LEFT JOIN asignaciones a ON a.equipo_id=e.id AND a.vigente=1
            LEFT JOIN responsables r ON r.id=a.responsable_id LEFT JOIN areas ar ON ar.id=a.area_id LEFT JOIN ubicaciones u ON u.id=a.ubicacion_id
            LEFT JOIN equipo_componentes p ON p.equipo_hijo_id=e.id AND p.vigente=1 LEFT JOIN equipos padre ON padre.id=p.equipo_padre_id";
    }
    public function equipment(EntityId $id): EquipmentRecord
    {
        $r = $this->query($this->equipmentSelect().' WHERE e.id = ?', [$id->value])->fetch();
        if (!$r) { throw new HttpFailure(404, 'Equipo no encontrado.'); }
        return EquipmentRecord::fromRow($r);
    }
    public function equipmentPage(array $query): array
    {
        queryFields($query, ['q','type','stateId','page']);
        $search = queryText($query,'q'); $type = queryText($query,'type',20,'all'); $state = queryText($query,'stateId',20,'all'); $page = queryPage($query);
        $where = ' WHERE 1=1'; $values = [];
        if ($type !== 'all') { if (EquipmentType::tryFrom($type) === null) { throw new HttpFailure(400, 'Tipo inválido.'); } $where .= ' AND t.codigo=?'; $values[]=$type; }
        if ($state !== 'all') { $where.=' AND e.estado_id=?'; $values[]=EntityId::parse($state)->value; }
        if ($search !== '') {
            $where.=" AND (CAST(e.id AS CHAR) = ? OR CONVERT(e.codigo_inventario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR CONVERT(e.numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR e.nombre_equipo LIKE ? ESCAPE '=' OR m.nombre LIKE ? ESCAPE '=' OR r.nombre LIKE ? ESCAPE '=' OR ar.nombre LIKE ? ESCAPE '=' OR u.nombre LIKE ? ESCAPE '=' OR EXISTS (SELECT 1 FROM equipo_imeis si WHERE si.equipo_id=e.id AND CONVERT(si.imei USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=') OR EXISTS (SELECT 1 FROM equipo_lineas sl JOIN lineas_telefonicas ln ON ln.id=sl.linea_id WHERE sl.equipo_id=e.id AND sl.vigente=1 AND CONVERT(ln.numero_e164 USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=') OR (s.codigo='ALMACEN' AND CONVERT((SELECT JSON_UNQUOTE(JSON_EXTRACT(ev.despues,'$.name')) FROM auditoria_eventos ev WHERE ev.equipo_id=e.id AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1) USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='))";
            $values[]=$search;
            array_push($values, ...array_fill(0,10,searchLike($search)));
        }
        $select = $this->equipmentSelect().$where;
        $total = (int)$this->query('SELECT COUNT(*) FROM ('.$select.') matches_equipment', $values)->fetchColumn();
        // Compare IDs as text so BIGINTs remain exact and nonnumeric searches are never coerced.
        $order=$search===''?' ORDER BY e.id DESC':' ORDER BY (CAST(e.id AS CHAR) = ?) DESC,e.id DESC';
        $rowValues=$search===''?$values:array_merge($values,[$search]);
        $rows = $this->query($select.$order.' LIMIT 20 OFFSET '.(($page-1)*20),$rowValues)->fetchAll();
        return ['items'=>array_map([EquipmentRecord::class,'fromRow'],$rows),'total'=>$total,'page'=>$page,'pageSize'=>20];
    }
    public function equipmentOptions(): array
    {
        $catalogs = $this->catalogs();
        $states = array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo'],'name'=>$r['nombre']], $this->query('SELECT id,codigo,nombre FROM estados_equipo ORDER BY nombre')->fetchAll());
        $responsibles = array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'name'=>$r['nombre'],'area'=>$r['area']], $this->query('SELECT r.id,r.nombre, MAX(ar.nombre) AS area FROM responsables r LEFT JOIN asignaciones a ON a.responsable_id=r.id AND a.vigente=1 LEFT JOIN areas ar ON ar.id=a.area_id WHERE r.activo=1 GROUP BY r.id,r.nombre ORDER BY r.nombre,r.id')->fetchAll());
        $parents = array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo_inventario'],'model'=>$r['modelo']], $this->query("SELECT e.id,e.codigo_inventario,m.nombre AS modelo FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN estados_equipo s ON s.id=e.estado_id WHERE t.codigo IN ('LAPTOP','PC') AND s.codigo<>'BAJA' ORDER BY e.codigo_inventario")->fetchAll());
        return ['catalogs'=>$catalogs,'states'=>$states,'responsibles'=>$responsibles,'parents'=>$parents];
    }
    public function dashboard(): array
    {
        $counts = [];
        foreach (EquipmentType::cases() as $type) { $counts[$type->value]=['total'=>0,'assigned'=>0,'available'=>0,'review'=>0,'retired'=>0]; }
        foreach ($this->query("SELECT t.codigo,COUNT(*) AS total,
                SUM(a.responsable_id IS NOT NULL) AS assigned,
                SUM(s.codigo IN ('OPERATIVO','ALMACEN') AND a.responsable_id IS NULL) AS available,
                SUM(s.codigo='MANTENIMIENTO') AS review,
                SUM(s.codigo='BAJA') AS retired
            FROM equipos e
            JOIN modelos m ON m.id=e.modelo_id
            JOIN tipos_equipo t ON t.id=m.tipo_equipo_id
            JOIN estados_equipo s ON s.id=e.estado_id
            LEFT JOIN asignaciones a ON a.equipo_id=e.id AND a.vigente=1
            GROUP BY t.codigo")->fetchAll() as $r) {
            $counts[$r['codigo']]=[
                'total'=>(int)$r['total'],'assigned'=>(int)$r['assigned'],'available'=>(int)$r['available'],
                'review'=>(int)$r['review'],'retired'=>(int)$r['retired'],
            ];
        }
        return ['types'=>$counts,'articles'=>(int)$this->query("SELECT COUNT(*) FROM articulos_conocimiento WHERE estado='PUBLICADO'")->fetchColumn()];
    }
    private function matchingEquipment(EquipmentInput $input, ?EntityId $target): ?string
    {
        $conditions=[]; $params=[];
        foreach (['numero_serie'=>$input->serial,'codigo_inventario'=>$input->code] as $column=>$value) { if ($value!==null) { $conditions[]='e.'.$column.'=?'; $params[]=$value; } }
        if ($target!==null) { $conditions[]='e.id=?'; $params[]=$target->value; }
        foreach ($input->imeis as $imei) { $conditions[]='EXISTS (SELECT 1 FROM equipo_imeis i WHERE i.equipo_id=e.id AND i.imei=?)'; $params[]=$imei['value']; }
        if ($conditions===[]) { return null; }
        $matches=$this->query('SELECT e.id FROM equipos e WHERE '.implode(' OR ',$conditions).' ORDER BY e.id FOR UPDATE',$params)->fetchAll(\PDO::FETCH_COLUMN);
        if (count($matches)>1 || $target!==null && count($matches)===1 && (string)$matches[0]!==$target->value) { throw new HttpFailure(409,'El serial, IMEI o código corresponde a equipos distintos. Revisa sus identidades; no se unieron los registros.'); }
        return $matches===[]?null:(string)$matches[0];
    }
    private function resolveResponsibleName(string $name, ?string $areaId): string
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
            throw new HttpFailure(409,'Hay varios responsables con ese nombre. Selecciona la sugerencia con su Id.');
        }
        $this->query('INSERT INTO responsables (codigo,tipo,nombre) VALUES (?, ?, ?)',
            ['RESP-'.strtoupper(bin2hex(random_bytes(8))),'PERSONA',$name]);
        return (string)$this->connection()->lastInsertId();
    }

    private function warehouseReturner(Destination $destination): array
    {
        $responsible = $destination->responsibleId?->value;
        if ($responsible === null && $destination->responsibleName !== null) {
            $responsible = $this->resolveResponsibleName($destination->responsibleName, $destination->areaId?->value);
        }
        if ($responsible === null) { return ['responsibleId'=>null,'name'=>null]; }
        $row = $this->query('SELECT nombre FROM responsables WHERE id=? AND activo=1',[$responsible])->fetch();
        if (!$row) { throw new HttpFailure(400,'Responsable no disponible.'); }
        return ['responsibleId'=>$responsible,'name'=>$row['nombre']];
    }

    private function updateDestination(string $id, ?Destination $destination, UserId $actor, string $requestId): bool
    {
        $current=$this->query('SELECT * FROM asignaciones WHERE equipo_id=? AND vigente=1 FOR UPDATE',[$id])->fetch() ?: null;
        if ($destination===null && $current===null) { return false; }
        $responsible=null;
        if ($destination!==null) {
            foreach (['areas'=>$destination->areaId,'ubicaciones'=>$destination->locationId] as $table=>$lookup) {
                $option=$this->query('SELECT activo FROM '.$table.' WHERE id=?',[$lookup->value])->fetch();
                $same=$current!==null && (string)$current[$table==='areas'?'area_id':'ubicacion_id']===$lookup->value;
                if (!$option || !$option['activo'] && !$same) { throw new HttpFailure(400,'Selecciona un área y una ubicación activas.'); }
            }
            if ($destination->responsibleId!==null) {
                $r=$this->query('SELECT id FROM responsables WHERE id=? AND activo=1',[$destination->responsibleId->value])->fetch();
                if (!$r) { throw new HttpFailure(400,'Responsable no disponible.'); } $responsible=(string)$r['id'];
            } elseif ($destination->responsibleName!==null) {
                $responsible=$this->resolveResponsibleName($destination->responsibleName,$destination->areaId->value);
            }
            if ($current!==null && ($current['responsable_id']===null?null:(string)$current['responsable_id'])===$responsible && (string)$current['area_id']===$destination->areaId->value && (string)$current['ubicacion_id']===$destination->locationId->value) { return false; }
        }
        $when=$this->query('SELECT GREATEST(UTC_TIMESTAMP(6), COALESCE(MAX(iniciada_en), UTC_TIMESTAMP(6))) FROM asignaciones WHERE equipo_id=? AND vigente=1',[$id])->fetchColumn();
        $this->query('UPDATE asignaciones SET finalizada_en=?,cerrado_por=? WHERE equipo_id=? AND vigente=1',[$when,$actor->value,$id]);
        $newId=$current===null?'0':(string)$current['id']; $after=null;
        if ($destination!==null) {
            $this->query('INSERT INTO asignaciones (equipo_id,responsable_id,area_id,ubicacion_id,iniciada_en,entregado_por) VALUES (?,?,?,?,?,?)',[$id,$responsible,$destination->areaId->value,$destination->locationId->value,$when,$actor->value]);
            $newId=$this->connection()->lastInsertId();
            $after=['responsibleId'=>$responsible,'areaId'=>$destination->areaId->value,'locationId'=>$destination->locationId->value];
        }
        $before=$current===null?null:['responsibleId'=>$current['responsable_id'],'areaId'=>$current['area_id'],'locationId'=>$current['ubicacion_id']];
        $this->changeAudit($destination===null?'ASIGNACION_CERRADA':'ASIGNACION_CAMBIADA','asignaciones',$newId,$actor,$before,$after,$requestId,$id);
        return true;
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
    public function saveEquipment(UserId $actor, ?EntityId $target, EquipmentInput $input, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$target,$input,$requestId): array {
            $this->lockInventory(); $this->lockEditor($actor);
            if ($target!==null) { $before=$this->equipment($target); if ($before->version()!==$input->version) { throw new HttpFailure(409,'El equipo cambió. Recarga la lista antes de guardar.'); } }
            $id=$this->matchingEquipment($input,$target); $created=$id===null;
            $before=$id===null?null:$this->equipment(new EntityId($id)); $old=$before?->jsonSerialize();
            $model=$this->query('SELECT m.activo,t.codigo FROM modelos m JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE m.id=?',[$input->modelId->value])->fetch();
            if (!$model || $model['codigo']!==$input->type->value || !$model['activo'] && ($old['modelId']??null)!==$input->modelId->value) { throw new HttpFailure(400,'Selecciona un modelo activo del tipo de equipo actual.'); }
            $state=$this->query('SELECT codigo FROM estados_equipo WHERE id=?',[$input->stateId->value])->fetchColumn();
            if ($state===false) { throw new HttpFailure(400,'Estado no disponible.'); }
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
                $this->query("INSERT INTO equipos (codigo_inventario,numero_serie,modelo_id,estado_id,nombre_equipo,descripcion,observaciones,creado_por,etapa_seguimiento)
                    VALUES (?,?,?,?,?,?,?,?,'NUEVO')",[$code,$serial,$input->modelId->value,$input->stateId->value,$hostname,$description,$notes,$actor->value]);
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
            $this->query('DELETE FROM equipo_imeis WHERE equipo_id=?',[$id]);
            foreach ($imeis as $imei) { $this->query('INSERT INTO equipo_imeis (imei,equipo_id,ranura) VALUES (?,?,?)',[$imei['value'],$id,$imei['slot']]); }
            $destination=$input->destination;
            $returner = null;
            if ($destination !== null && (($destination->areaId === null) !== ($destination->locationId === null))) {
                throw new HttpFailure(400,'Selecciona tanto el área como la ubicación, o deja ambos campos vacíos.');
            }
            if ($state==='ALMACEN') {
                if ($destination!==null) {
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
}
function handleEquipment(string $method, string $path, array $query, array $body, EquipmentRepository $repo, UserId $actor, string $requestId): array
{
    if ($method==='GET' && $path==='/dashboard') { return [200,$repo->dashboard()]; }
    if ($method==='GET' && $path==='/equipment/options') { return [200,$repo->equipmentOptions()]; }
    if ($method==='GET' && $path==='/equipment') { return [200,$repo->equipmentPage($query)]; }
    if ($method==='POST' && $path==='/equipment') { $result=$repo->saveEquipment($actor,null,EquipmentInput::parse($body,false),$requestId); return [$result['created']?201:200,$result]; }
    if (preg_match('#^/equipment/([^/]+)$#D',$path,$m)) {
        $id=new EntityId($m[1]);
        if ($method==='GET') { return [200,$repo->equipment($id)]; }
        if ($method==='PATCH') { return [200,$repo->saveEquipment($actor,$id,EquipmentInput::parse($body,true),$requestId)]; }
    }
    if ($method==='POST' && preg_match('#^/equipment/([^/]+)/retire$#D',$path,$m)) {
        return [200,$repo->retireEquipment($actor,new EntityId($m[1]),secureDisposalInput($body),$requestId)];
    }
    throw new HttpFailure(404,'Recurso no encontrado.');
}
