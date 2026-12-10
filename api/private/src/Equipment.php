<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/EquipmentReports.php';

final class Destination
{
    public function __construct(public readonly ?EntityId $areaId, public readonly ?EntityId $locationId,
        public readonly ?EntityId $responsibleId, public readonly ?string $responsibleName,
        public readonly ?array $responsibles = null, public readonly ?string $payroll = null) {}

    private static function payroll(mixed $value): ?string
    {
        $payroll = optionalText($value,24);
        if ($payroll !== null && !preg_match('/^[0-9]{1,24}$/D',$payroll)) {
            throw new HttpFailure(400,'La nómina solo admite dígitos.');
        }
        return $payroll;
    }

    public static function parse(mixed $value): ?self
    {
        if ($value === null) { return null; }
        if (!is_object($value)) { throw new HttpFailure(400, 'Destino inválido.'); }
        $data = get_object_vars($value);
        exactFields($data, ['areaId', 'locationId', 'responsibleId', 'responsibleName',
            ...(array_key_exists('responsibles',$data) ? ['responsibles'] : []),
            ...(array_key_exists('payroll',$data) ? ['payroll'] : [])]);
        $id = EntityId::optional($data['responsibleId']); $name = optionalText($data['responsibleName'], 180);
        $payroll = self::payroll($data['payroll'] ?? null);
        if ($id !== null && $name !== null) { throw new HttpFailure(400, 'Selecciona un responsable existente o escribe uno nuevo.'); }
        if ($payroll !== null && $id === null && $name === null) { throw new HttpFailure(400,'Indica a quién corresponde la nómina.'); }
        $people = null;
        if (array_key_exists('responsibles',$data)) {
            if ($id !== null || $name !== null || !is_array($data['responsibles']) ||
                !array_is_list($data['responsibles']) || count($data['responsibles']) > 50) {
                throw new HttpFailure(400, 'Revisa la lista de responsables.');
            }
            $people = [];
            foreach ($data['responsibles'] as $person) {
                if (!is_object($person)) { throw new HttpFailure(400, 'Responsable inválido.'); }
                $person = get_object_vars($person); exactFields($person,['responsibleId','responsibleName',
                    ...(array_key_exists('payroll',$person) ? ['payroll'] : [])]);
                $personId = EntityId::optional($person['responsibleId']);
                $personName = optionalText($person['responsibleName'],180);
                if (($personId === null) === ($personName === null)) {
                    throw new HttpFailure(400,'Selecciona una persona existente o escribe su nombre.');
                }
                $people[] = ['id'=>$personId,'name'=>$personName,'payroll'=>self::payroll($person['payroll'] ?? null)];
            }
        }
        return new self(EntityId::optional($data['areaId']), EntityId::optional($data['locationId']), $id, $name, $people, $payroll);
    }
}
final class EquipmentInput
{
    /** @param list<array{value:string,slot:int}> $imeis */
    public function __construct(public readonly EquipmentType $type, public readonly ?string $code, public readonly ?string $serial,
        public readonly EntityId $modelId, public readonly EntityId $stateId, public readonly ?string $hostname,
        public readonly ?string $description, public readonly ?string $notes, public readonly array $imeis,
        public readonly ?string $line, public readonly ?Destination $destination, public readonly ?EntityId $parentId,
        public readonly ?string $version, public readonly ?string $purchaseDate = null) {}
    public static function parse(array $body, bool $editing): self
    {
        exactFields($body, ['type','code','serial','modelId','stateId','hostname','description','notes','imeis','line','destination','parentId','version',
            ...(array_key_exists('purchaseDate',$body) ? ['purchaseDate'] : [])]);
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
        if ($line !== null) {
            if (preg_match('/^[1-9][0-9]{9}$/D', $line)) {
                $line = '+52' . $line;
            } elseif (!preg_match('/^\+[1-9][0-9]{1,14}$/D', $line)) {
                throw new HttpFailure(400, 'Escribe el número telefónico de 10 dígitos.');
            }
        }
        if (!$editing && $body['version'] !== null) { throw new HttpFailure(400, 'Versión inválida.'); }
        $parent = EntityId::optional($body['parentId']);
        if ($parent !== null && $type !== EquipmentType::Other) { throw new HttpFailure(400, 'Solo Otros dispositivos se vincula como accesorio de un equipo principal.'); }
        return new self($type, $code, $serial, EntityId::parse($body['modelId']), EntityId::parse($body['stateId']), optionalText($body['hostname'],100),
            optionalText($body['description'],255), optionalText($body['notes'],10000,true), $imeis, $line, Destination::parse($body['destination']),
            $parent, $editing ? dataVersion($body['version']) : null, isset($body['purchaseDate']) ? assetDate($body['purchaseDate']) : null);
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
            'responsibles'=>json_decode($r['responsables'] ?? '[]',true,8,JSON_THROW_ON_ERROR),
            'warehouseReturnerId'=>$delivery['responsibleId'] ?? null,'warehouseReturner'=>$delivery['name'] ?? null,
            'areaId'=>$r['area_id']===null?null:(string)$r['area_id'],'area'=>$r['area'],
            'locationId'=>$r['ubicacion_id']===null?null:(string)$r['ubicacion_id'],'location'=>$r['ubicacion'],
            'imeis'=>json_decode($r['imeis'] ?? '[]', true, 8, JSON_THROW_ON_ERROR),'line'=>$r['linea'],
            'parentId'=>$r['padre_id']===null?null:(string)$r['padre_id'],'parentCode'=>$r['padre_codigo'],
            'components'=>json_decode($r['componentes'] ?? '[]', true, 8, JSON_THROW_ON_ERROR),
            'purchaseDate'=>$r['fecha_compra'] ?? null,'createdAt'=>$r['creado_en'],'version'=>$r['actualizado_en']]);
    }
    public function jsonSerialize(): array { return $this->data; }
    public function id(): string { return $this->data['id']; }
    public function version(): string { return $this->data['version']; }
}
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

    private function responsiblePayroll(string $alias): string
    {
        return $this->hasIdentitySchema() ? "CONVERT($alias.numero_nomina USING utf8mb4) COLLATE utf8mb4_unicode_ci" : 'NULL';
    }

    private function responsibleMatches(string $alias): string
    {
        return "($alias.nombre LIKE ? ESCAPE '=' OR ".$this->responsiblePayroll($alias)." LIKE ? ESCAPE '=')";
    }

    private function equipmentSelect(): string
    {
        $payroll = $this->hasIdentitySchema() ? ", 'payroll',rx.numero_nomina" : '';
        return "SELECT e.*, t.codigo AS tipo, m.nombre AS modelo, b.nombre AS marca, s.codigo AS estado_codigo, s.nombre AS estado_nombre,
            a.responsable_id, r.nombre AS responsable, a.area_id, ar.nombre AS area, a.ubicacion_id, u.nombre AS ubicacion,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('assignmentId',CAST(ax.id AS CHAR),'id',CAST(rx.id AS CHAR),'name',rx.nombre,'type',rx.tipo,'area',ax_area.nombre$payroll) ORDER BY ax.id)
                FROM asignaciones ax JOIN responsables rx ON rx.id=ax.responsable_id JOIN areas ax_area ON ax_area.id=ax.area_id
                WHERE ax.equipo_id=e.id AND ax.vigente=1) AS responsables,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('value', i.imei, 'slot', i.ranura) ORDER BY i.ranura) FROM equipo_imeis i WHERE i.equipo_id=e.id) AS imeis,
            (SELECT l.numero_e164 FROM equipo_lineas el JOIN lineas_telefonicas l ON l.id=el.linea_id WHERE el.equipo_id=e.id AND el.vigente=1 AND el.ranura=1 LIMIT 1) AS linea,
            (SELECT ev.despues FROM auditoria_eventos ev WHERE ev.equipo_id=e.id AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1) AS entrega_almacen,
            p.equipo_padre_id AS padre_id, padre.codigo_inventario AS padre_codigo,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', CAST(h.id AS CHAR), 'code', h.codigo_inventario, 'model', hm.nombre))
                FROM equipo_componentes c JOIN equipos h ON h.id=c.equipo_hijo_id JOIN modelos hm ON hm.id=h.modelo_id WHERE c.equipo_padre_id=e.id AND c.vigente=1) AS componentes
            FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN marcas b ON b.id=m.marca_id
            JOIN estados_equipo s ON s.id=e.estado_id LEFT JOIN asignaciones a ON a.id=(
                SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1 ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
            LEFT JOIN responsables r ON r.id=a.responsable_id LEFT JOIN areas ar ON ar.id=a.area_id LEFT JOIN ubicaciones u ON u.id=a.ubicacion_id
            LEFT JOIN equipo_componentes p ON p.equipo_hijo_id=e.id AND p.vigente=1 LEFT JOIN equipos padre ON padre.id=p.equipo_padre_id";
    }
    public function equipment(EntityId $id): EquipmentRecord
    {
        $r = $this->query($this->equipmentSelect().' WHERE e.id = ?', [$id->value])->fetch();
        if (!$r) { throw new HttpFailure(404, 'Equipo no encontrado.'); }
        return EquipmentRecord::fromRow($r);
    }
    private function availableEquipmentCondition(): string
    {
        return "s.codigo IN ('OPERATIVO','ALMACEN','LEGADO_1') AND a.responsable_id IS NULL";
    }
    private function maintenanceEquipmentCondition(): string
    {
        return "s.codigo IN ('MANTENIMIENTO','LEGADO_2')";
    }
    public function equipmentPage(array $query): array
    {
        queryFields($query, ['id','q','type','stateId','available','review','page']);
        $search = queryText($query,'q'); $type = queryText($query,'type',20,'all'); $state = queryText($query,'stateId',20,'all'); $page = queryPage($query);
        $where = ' WHERE 1=1'; $values = [];
        if (isset($query['id'])) { $where .= ' AND e.id=?'; $values[] = EntityId::parse($query['id'])->value; }
        if (assetChoice(queryText($query,'available',1,'0'),['0','1'],'Filtro de disponibilidad inválido.') === '1') {
            $where .= ' AND '.$this->availableEquipmentCondition();
        }
        if (assetChoice(queryText($query,'review',1,'0'),['0','1'],'Filtro de mantenimiento inválido.') === '1') {
            $where .= ' AND '.$this->maintenanceEquipmentCondition();
        }
        if ($type !== 'all') { if (EquipmentType::tryFrom($type) === null) { throw new HttpFailure(400, 'Tipo inválido.'); } $where .= ' AND t.codigo=?'; $values[]=$type; }
        if ($state !== 'all') { $where.=' AND e.estado_id=?'; $values[]=EntityId::parse($state)->value; }
        if ($search !== '') {
            $personMatch = $this->responsibleMatches('sr');
            $returnerPayroll = $this->responsiblePayroll('entrega');
            $lastDelivery = "(SELECT ev.despues FROM auditoria_eventos ev WHERE ev.equipo_id=e.id
                AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1)";
            $where.=" AND (CAST(e.id AS CHAR) = ? OR CONVERT(e.codigo_inventario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR CONVERT(e.numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR e.nombre_equipo LIKE ? ESCAPE '=' OR m.nombre LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM asignaciones sa JOIN responsables sr ON sr.id=sa.responsable_id
                    WHERE sa.equipo_id=e.id AND sa.vigente=1 AND $personMatch)
                OR ar.nombre LIKE ? ESCAPE '=' OR u.nombre LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM equipo_imeis si WHERE si.equipo_id=e.id
                    AND CONVERT(si.imei USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')
                OR EXISTS (SELECT 1 FROM equipo_lineas sl JOIN lineas_telefonicas ln ON ln.id=sl.linea_id
                    WHERE sl.equipo_id=e.id AND sl.vigente=1
                    AND CONVERT(ln.numero_e164 USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')
                OR (s.codigo='ALMACEN' AND (CONVERT(JSON_VALUE($lastDelivery,'$.name') USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                    OR EXISTS (SELECT 1 FROM responsables entrega WHERE entrega.id=JSON_VALUE($lastDelivery,'$.responsibleId')
                        AND $returnerPayroll LIKE ? ESCAPE '='))))";
            $values[]=$search;
            array_push($values, ...array_fill(0,12,searchLike($search)));
        }
        $select = $this->equipmentSelect().$where;
        $total = (int)$this->query('SELECT COUNT(*) FROM ('.$select.') matches_equipment', $values)->fetchColumn();
        // Compare IDs as text so BIGINTs remain exact and nonnumeric searches are never coerced.
        $order=$search===''?' ORDER BY e.id DESC':' ORDER BY (CAST(e.id AS CHAR) = ?) DESC,e.id DESC';
        $rowValues=$search===''?$values:array_merge($values,[$search]);
        $rows = $this->query($select.$order.' LIMIT 20 OFFSET '.(($page-1)*20),$rowValues)->fetchAll();
        return ['items'=>array_map([EquipmentRecord::class,'fromRow'],$rows),'total'=>$total,'page'=>$page,'pageSize'=>20];
    }
    public function equipmentOptions(?EquipmentType $type = null): array
    {
        $catalogs = $this->equipmentCatalogs($type);
        $states = array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo'],'name'=>$r['nombre']], $this->query('SELECT id,codigo,nombre FROM estados_equipo ORDER BY nombre')->fetchAll());
        $responsibles = $type === null ? $this->equipmentResponsibles() : [];
        $parents = $type === null || $type === EquipmentType::Other
            ? array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo_inventario'],'model'=>$r['modelo'],'serial'=>$r['numero_serie']], $this->query("SELECT e.id,e.codigo_inventario,e.numero_serie,m.nombre AS modelo FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN estados_equipo s ON s.id=e.estado_id WHERE t.codigo IN ('LAPTOP','PC') AND s.codigo<>'BAJA' ORDER BY m.nombre,e.numero_serie,e.id")->fetchAll())
            : [];
        return ['catalogs'=>$catalogs,'states'=>$states,'responsibles'=>$responsibles,'parents'=>$parents,
            'purchaseIntake'=>$this->hasEquipmentPurchaseSchema()];
    }
    public function equipmentResponsibles(?string $search = null, ?EntityId $id = null): array
    {
        $payroll = $this->responsiblePayroll('r');
        $people = "SELECT r.id,r.nombre,r.tipo,$payroll AS nomina FROM responsables r WHERE r.activo=1";
        $params = [];
        if ($id !== null) {
            $people .= ' AND r.id=?';
            $params[] = $id->value;
        } elseif ($search !== null) {
            $order = 'r.nombre,r.id';
            if ($search !== '') {
                $pattern = searchLike($search);
                $people .= " AND (r.nombre LIKE ? ESCAPE '=' OR $payroll LIKE ? ESCAPE '=')";
                $params = [$pattern,$pattern,$search,$search];
                $order = "($payroll=?) DESC,(r.nombre=?) DESC,".$order;
            }
            $people .= ' ORDER BY '.$order.' LIMIT 30';
        }
        $rows = $this->query("SELECT r.id,r.nombre,r.tipo,r.nomina,
            (SELECT MAX(ar.nombre) FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
                WHERE a.responsable_id=r.id AND a.vigente=1) AS area,
            (SELECT CONCAT_WS(' · ',mr.nombre,er.numero_serie) FROM asignaciones ax JOIN equipos er ON er.id=ax.equipo_id
                JOIN modelos mr ON mr.id=er.modelo_id WHERE ax.responsable_id=r.id ORDER BY ax.vigente DESC,ax.iniciada_en DESC LIMIT 1) AS equipo
            FROM ($people) r ORDER BY r.nombre,r.id",$params)->fetchAll();
        return array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'name'=>$r['nombre'],'area'=>$r['area'],
            'equipment'=>$r['equipo'],'type'=>$r['tipo'],'payroll'=>$r['nomina']], $rows);
    }
    public function dashboard(): array
    {
        $counts = [];
        foreach (EquipmentType::cases() as $type) { $counts[$type->value]=['total'=>0,'assigned'=>0,'available'=>0,'review'=>0,'retired'=>0]; }
        $available = $this->availableEquipmentCondition();
        $maintenance = $this->maintenanceEquipmentCondition();
        foreach ($this->query("SELECT t.codigo,COUNT(*) AS total,
                SUM(a.responsable_id IS NOT NULL) AS assigned,
                SUM($available) AS available,
                SUM($maintenance) AS review,
                SUM(s.codigo='BAJA') AS retired
            FROM equipos e
            JOIN modelos m ON m.id=e.modelo_id
            JOIN tipos_equipo t ON t.id=m.tipo_equipo_id
            JOIN estados_equipo s ON s.id=e.estado_id
            LEFT JOIN asignaciones a ON a.id=(
                SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1 ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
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

    private function updateDestination(string $id, ?Destination $destination, UserId $actor, string $requestId): bool
    {
        $current=$this->query('SELECT a.*,ar.nombre AS area_nombre FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
            WHERE a.equipo_id=? AND a.vigente=1 ORDER BY a.responsable_id IS NULL,a.id FOR UPDATE',[$id])->fetchAll();
        if ($destination===null && $current===[]) { return false; }
        $targets=[];
        if ($destination!==null) {
            foreach (['areas'=>$destination->areaId,'ubicaciones'=>$destination->locationId] as $table=>$lookup) {
                $option=$this->query('SELECT activo,nombre FROM '.$table.' WHERE id=?',[$lookup->value])->fetch();
                $same=$current!==[] && (string)$current[0][$table==='areas'?'area_id':'ubicacion_id']===$lookup->value;
                if (!$option || !$option['activo'] && !$same) { throw new HttpFailure(400,'Selecciona un área y una ubicación activas.'); }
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
    if ($method==='GET' && preg_match('#^/equipment/reports/(purchases|phones)$#D',$path,$report)) {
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
