<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface PhysicalCountRepository
{
    public function physicalCounts(): array;
    public function physicalCount(EntityId $id): array;
    public function startPhysicalCount(UserId $actor, string $name, ?EntityId $area, string $requestId): array;
    public function scanPhysicalCount(UserId $actor, EntityId $id, ?EntityId $equipment, ?string $code): array;
    public function closePhysicalCount(UserId $actor, EntityId $id, string $requestId): array;
}

function handlePhysicalCounts(string $method, string $path, array $body, PhysicalCountRepository $repo, UserId $actor, string $requestId): array
{
    if ($path === '/counts') {
        if ($method === 'GET') { return [200,$repo->physicalCounts()]; }
        if ($method === 'POST') {
            exactFields($body,['name','areaId']);
            return [201,$repo->startPhysicalCount($actor,dataText($body['name'],120),EntityId::optional($body['areaId']),$requestId)];
        }
    }
    if (preg_match('#^/counts/([^/]+)$#D',$path,$m) && $method === 'GET') { return [200,$repo->physicalCount(new EntityId($m[1]))]; }
    if ($method === 'POST' && preg_match('#^/counts/([^/]+)/scans$#D',$path,$m)) {
        exactFields($body,array_keys($body) === ['equipmentId'] ? ['equipmentId'] : ['code']);
        $equipment = array_key_exists('equipmentId',$body) ? EntityId::parse($body['equipmentId']) : null;
        $code = $equipment === null ? dataText($body['code'],100) : null;
        return [200,$repo->scanPhysicalCount($actor,new EntityId($m[1]),$equipment,$code)];
    }
    if ($method === 'POST' && preg_match('#^/counts/([^/]+)/close$#D',$path,$m)) {
        exactFields($body,[]);
        return [200,$repo->closePhysicalCount($actor,new EntityId($m[1]),$requestId)];
    }
    throw new HttpFailure(404,'Recurso no encontrado.');
}

trait ManagesPhysicalCounts
{
    private ?bool $countSchema = null;
    private function countListLimit(): int { return 500; }

    private function requireCountSchema(): void
    {
        $this->countSchema ??= (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME IN ('conteos_fisicos','conteo_lecturas')")->fetchColumn() === 2;
        if (!$this->countSchema) { throw new HttpFailure(503,'Aplica 024_conteo_fisico.sql para habilitar el conteo físico.'); }
    }

    /** Equipos que deberían encontrarse: todos los que no están dados de baja, y del área si el conteo la acota. */
    private function countScope(?string $areaId): array
    {
        $sql = "FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id JOIN modelos m ON m.id=e.modelo_id
            LEFT JOIN asignaciones a ON a.id=(SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1
                ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
            LEFT JOIN responsables r ON r.id=a.responsable_id LEFT JOIN areas ar ON ar.id=a.area_id
            WHERE s.codigo NOT IN ('BAJA','LEGADO_3')";
        return $areaId === null ? [$sql,[]] : [$sql.' AND a.area_id=?',[$areaId]];
    }

    private function countEquipmentRecord(array $row): array
    {
        return ['id'=>(string)$row['id'],'model'=>$row['modelo'],'serial'=>$row['numero_serie'],'person'=>$row['responsable'],'area'=>$row['area']];
    }

    private function countRow(string $id, bool $lock = false): array
    {
        $row = $this->query('SELECT c.*,ar.nombre AS area_nombre,u.nombre_usuario AS creador FROM conteos_fisicos c
            JOIN usuarios u ON u.id=c.creado_por LEFT JOIN areas ar ON ar.id=c.area_id WHERE c.id=?'.($lock ? ' FOR UPDATE' : ''),[$id])->fetch();
        if (!$row) { throw new HttpFailure(404,'Conteo no encontrado.'); }
        return $row;
    }

    private function countSummary(array $row): array
    {
        $closed = $row['cerrado_en'] !== null;
        [$scope,$args] = $this->countScope($row['area_id'] === null ? null : (string)$row['area_id']);
        $expected = $closed ? (int)$row['esperados'] : (int)$this->query('SELECT COUNT(*) '.$scope,$args)->fetchColumn();
        $reads = $this->query('SELECT COALESCE(SUM(esperado=1),0) AS found,COALESCE(SUM(esperado=0),0) AS extra FROM conteo_lecturas WHERE conteo_id=?',
            [$row['id']])->fetch();
        $found = $closed ? (int)$row['encontrados'] : (int)$reads['found'];
        return ['id'=>(string)$row['id'],'name'=>$row['nombre'],'areaId'=>$row['area_id'] === null ? null : (string)$row['area_id'],
            'area'=>$row['area_nombre'],'createdBy'=>$row['creador'],'createdAt'=>$row['creado_en'],'closedAt'=>$row['cerrado_en'],
            'expected'=>$expected,'found'=>$found,'missing'=>max(0,$expected-$found),'unexpected'=>(int)$reads['extra']];
    }

    public function physicalCounts(): array
    {
        $this->requireCountSchema();
        $rows = $this->query('SELECT c.id FROM conteos_fisicos c ORDER BY c.id DESC LIMIT 30')->fetchAll(\PDO::FETCH_COLUMN);
        return ['items'=>array_map(fn($id)=>$this->countSummary($this->countRow((string)$id)),$rows)];
    }

    public function physicalCount(EntityId $id): array
    {
        $this->requireCountSchema();
        $row = $this->countRow($id->value);
        $summary = $this->countSummary($row);
        if ($row['cerrado_en'] !== null) {
            $missing = $row['faltantes'] === null ? [] : json_decode($row['faltantes'],true,512,JSON_THROW_ON_ERROR);
        } else {
            [$scope,$args] = $this->countScope($row['area_id'] === null ? null : (string)$row['area_id']);
            $missing = array_map($this->countEquipmentRecord(...),$this->query('SELECT e.id,m.nombre AS modelo,e.numero_serie,r.nombre AS responsable,ar.nombre AS area '
                .$scope.' AND NOT EXISTS (SELECT 1 FROM conteo_lecturas l WHERE l.conteo_id=? AND l.equipo_id=e.id)
                ORDER BY ar.nombre,e.id LIMIT '.$this->countListLimit(),[...$args,$id->value])->fetchAll());
        }
        $extra = array_map($this->countEquipmentRecord(...),$this->query('SELECT e.id,m.nombre AS modelo,e.numero_serie,
                (SELECT r.nombre FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id WHERE a.equipo_id=e.id AND a.vigente=1 LIMIT 1) AS responsable,
                (SELECT ar.nombre FROM asignaciones a JOIN areas ar ON ar.id=a.area_id WHERE a.equipo_id=e.id AND a.vigente=1 LIMIT 1) AS area
            FROM conteo_lecturas l JOIN equipos e ON e.id=l.equipo_id JOIN modelos m ON m.id=e.modelo_id
            WHERE l.conteo_id=? AND l.esperado=0 ORDER BY l.id DESC LIMIT '.$this->countListLimit(),[$id->value])->fetchAll());
        return $summary+['missingItems'=>$missing,'unexpectedItems'=>$extra];
    }

    public function startPhysicalCount(UserId $actor, string $name, ?EntityId $area, string $requestId): array
    {
        $this->requireCountSchema();
        return $this->transaction(function () use ($actor,$name,$area,$requestId): array {
            $this->lockEditor($actor);
            if ($area !== null && !$this->query('SELECT 1 FROM areas WHERE id=? AND activo=1',[$area->value])->fetchColumn()) {
                throw new HttpFailure(400,'Selecciona un área activa.');
            }
            $this->query('INSERT INTO conteos_fisicos (nombre,area_id,creado_por) VALUES (?,?,?)',[$name,$area?->value,$actor->value]);
            $id = (string)$this->connection()->lastInsertId();
            $this->changeAudit('CONTEO_FISICO_INICIADO','conteos_fisicos',$id,$actor,null,['name'=>$name,'areaId'=>$area?->value],$requestId);
            return $this->countSummary($this->countRow($id));
        });
    }

    public function scanPhysicalCount(UserId $actor, EntityId $id, ?EntityId $equipment, ?string $code): array
    {
        $this->requireCountSchema();
        return $this->transaction(function () use ($actor,$id,$equipment,$code): array {
            $this->lockEditor($actor);
            $count = $this->countRow($id->value,true);
            if ($count['cerrado_en'] !== null) { throw new HttpFailure(409,'Este conteo ya está cerrado.'); }
            $ids = $equipment !== null
                ? $this->query('SELECT id FROM equipos WHERE id=?',[$equipment->value])->fetchAll(\PDO::FETCH_COLUMN)
                : $this->query('SELECT id FROM equipos WHERE numero_serie=? OR codigo_inventario=?',[$code,$code])->fetchAll(\PDO::FETCH_COLUMN);
            if (count($ids) > 1) { throw new HttpFailure(409,'Ese código coincide con más de un equipo. Escanea la etiqueta.'); }
            if ($ids === []) { throw new HttpFailure(404,'No encontramos un equipo con ese código.'); }
            $equipmentId = (string)$ids[0];
            [$scope,$args] = $this->countScope($count['area_id'] === null ? null : (string)$count['area_id']);
            $record = $this->query('SELECT e.id,m.nombre AS modelo,e.numero_serie,r.nombre AS responsable,ar.nombre AS area '.$scope.' AND e.id=?',
                [...$args,$equipmentId])->fetch();
            $expected = (bool)$record;
            if (!$record) {
                $record = $this->query('SELECT e.id,m.nombre AS modelo,e.numero_serie,NULL AS responsable,NULL AS area
                    FROM equipos e JOIN modelos m ON m.id=e.modelo_id WHERE e.id=?',[$equipmentId])->fetch();
            }
            $previous = $this->query('SELECT 1 FROM conteo_lecturas WHERE conteo_id=? AND equipo_id=?',[$id->value,$equipmentId])->fetchColumn();
            if ($previous) { $result = 'REPETIDO'; }
            else {
                $this->query('INSERT INTO conteo_lecturas (conteo_id,equipo_id,esperado,leido_por) VALUES (?,?,?,?)',
                    [$id->value,$equipmentId,$expected ? 1 : 0,$actor->value]);
                $result = $expected ? 'ENCONTRADO' : 'FUERA_DE_ALCANCE';
            }
            return ['result'=>$result,'equipment'=>$this->countEquipmentRecord($record),'count'=>$this->countSummary($this->countRow($id->value))];
        });
    }

    public function closePhysicalCount(UserId $actor, EntityId $id, string $requestId): array
    {
        $this->requireCountSchema();
        return $this->transaction(function () use ($actor,$id,$requestId): array {
            $this->lockEditor($actor);
            $count = $this->countRow($id->value,true);
            if ($count['cerrado_en'] !== null) { throw new HttpFailure(409,'Este conteo ya está cerrado.'); }
            $detail = $this->physicalCount($id);
            $this->query('UPDATE conteos_fisicos SET cerrado_por=?,cerrado_en=UTC_TIMESTAMP(6),esperados=?,encontrados=?,faltantes=? WHERE id=?',
                [$actor->value,$detail['expected'],$detail['found'],json_encode($detail['missingItems'],JSON_THROW_ON_ERROR),$id->value]);
            $this->changeAudit('CONTEO_FISICO_CERRADO','conteos_fisicos',$id->value,$actor,null,
                ['expected'=>$detail['expected'],'found'=>$detail['found'],'missing'=>$detail['missing'],'unexpected'=>$detail['unexpected']],$requestId);
            return $this->physicalCount($id);
        });
    }
}
