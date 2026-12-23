<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

enum EquipmentType: string
{
    case Laptop = 'LAPTOP'; case Pc = 'PC'; case Phone = 'TELEFONO'; case Other = 'OTRO';
}
final class CatalogOption
{
    public readonly string $version;
    public function __construct(public readonly string $id, public readonly string $name,
        public readonly ?string $code, public readonly bool $active) { $this->version=hash('sha256',json_encode([$id,$name,$code,$active],JSON_THROW_ON_ERROR)); }
}
final class CatalogModel
{
    public readonly string $version;
    public function __construct(public readonly string $id, public readonly string $name,
        public readonly string $brand, public readonly string $brandId, public readonly EquipmentType $type, public readonly bool $active) { $this->version=hash('sha256',json_encode([$id,$name,$brand,$brandId,$type->value,$active],JSON_THROW_ON_ERROR)); }
}
final class CatalogCollection
{
    /** @param list<CatalogModel> $models @param list<CatalogOption> $brands @param list<CatalogOption> $areas @param list<CatalogOption> $locations */
    public function __construct(public readonly array $models, public readonly array $brands,
        public readonly array $areas, public readonly array $locations) {}
}
interface CatalogRepository { public function catalogs(): CatalogCollection; }
interface CatalogWriter extends CatalogRepository
{
    public function createModel(UserId $actor, ModelInput $input, string $requestId): ModelCreated;
}
interface CatalogManager extends CatalogWriter
{
    public function updateModel(UserId $actor, EntityId $id, ModelInput $input, bool $active, string $version, string $requestId): CatalogModel;
    public function createCatalogOption(UserId $actor, string $kind, string $name, string $requestId): array;
    public function updateCatalogOption(UserId $actor, string $kind, EntityId $id, string $name, bool $active, string $version, string $requestId): CatalogOption;
    public function removeUnusedBrand(UserId $actor, EntityId $id, string $version, string $requestId): void;
}
final class ModelInput
{
    public function __construct(public readonly string $name, public readonly string $brand, public readonly EquipmentType $type) {}
    public static function parse(array $body): self
    {
        if (!fields($body, ['name', 'brand', 'type'])) { throw new HttpFailure(400, 'Completa el nombre, la marca y el tipo de equipo.'); }
        $normalize = static function (string $value, int $maximum): string {
            if (!preg_match('//u', $value) || preg_match('/[\p{Cc}\p{Cf}]/u', $value)) { throw new HttpFailure(400, 'Usa texto válido sin caracteres de control.'); }
            $value = trim(preg_replace('/\s+/u', ' ', $value));
            $length = preg_match_all('/./us', $value);
            if ($length < 1 || $length > $maximum) { throw new HttpFailure(400, 'El modelo admite hasta 150 caracteres y la marca hasta 100.'); }
            return $value;
        };
        $type = EquipmentType::tryFrom($body['type']);
        if ($type === null) { throw new HttpFailure(400, 'Selecciona un tipo de equipo válido.'); }
        return new self($normalize($body['name'], 150), $normalize($body['brand'], 100), $type);
    }
}
final class ModelCreated
{
    public function __construct(public readonly CatalogModel $model, public readonly bool $created) {}
}
trait ReadsCatalogs
{
    /** Devuelve el ID de la marca y, si se crea aquí junto con un modelo, deja constancia en la auditoría. */
    private function ensureBrand(string $name, UserId $actor, string $requestId): string
    {
        $insert = $this->query('INSERT INTO marcas (nombre) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [$name]);
        $id = (string)$this->query('SELECT id FROM marcas WHERE nombre = ?', [$name])->fetchColumn();
        if ($insert->rowCount() === 1) {
            $this->changeAudit('CATALOGO_CREADO', 'marcas', $id, $actor, null, ['name'=>$name], $requestId, null, 'Marca creada junto con un modelo.');
        }
        return $id;
    }

    private function modelRecord(string $id): CatalogModel
    {
        $r=$this->query('SELECT m.id,m.nombre,m.activo,b.nombre AS marca,b.id AS marca_id,t.codigo AS tipo FROM modelos m JOIN marcas b ON b.id=m.marca_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id WHERE m.id=?',[$id])->fetch();
        if (!$r) { throw new HttpFailure(404,'Modelo no encontrado.'); }
        return new CatalogModel((string)$r['id'],$r['nombre'],$r['marca'],(string)$r['marca_id'],EquipmentType::from($r['tipo']),(bool)$r['activo']);
    }
    public function catalogs(): CatalogCollection
    {
        return $this->equipmentCatalogs();
    }
    private function equipmentCatalogs(?EquipmentType $type = null): CatalogCollection
    {
        $modelSql = 'SELECT m.id, m.nombre, m.activo, m.marca_id, b.nombre AS marca, t.codigo AS tipo
            FROM modelos m JOIN marcas b ON b.id = m.marca_id JOIN tipos_equipo t ON t.id = m.tipo_equipo_id';
        if ($type !== null) { $modelSql .= ' WHERE t.codigo = ?'; }
        $models = array_map(static fn(array $row): CatalogModel => new CatalogModel((string) $row['id'], $row['nombre'],
            $row['marca'], (string) $row['marca_id'], EquipmentType::from($row['tipo']), (bool) $row['activo']),
            $this->query($modelSql.' ORDER BY t.codigo, b.nombre, m.nombre', $type === null ? [] : [$type->value])->fetchAll());
        $brands = array_map(static fn(array $row): CatalogOption => new CatalogOption((string) $row['id'], $row['nombre'], null, true),
            $this->query('SELECT id, nombre FROM marcas ORDER BY nombre')->fetchAll());
        $options = [];
        foreach (['areas' => 'areas', 'locations' => 'ubicaciones'] as $key => $table) {
            $options[$key] = array_map(static fn(array $row): CatalogOption => new CatalogOption((string) $row['id'], $row['nombre'], $row['codigo'], (bool) $row['activo']),
                $this->query('SELECT id, nombre, codigo, activo FROM ' . $table . ' ORDER BY nombre')->fetchAll());
        }
        return new CatalogCollection($models, $brands, $options['areas'], $options['locations']);
    }
    public function createModel(UserId $actor, ModelInput $input, string $requestId): ModelCreated
    {
        return $this->transaction(function () use ($actor, $input, $requestId): ModelCreated {
            $this->lockInventory();
            $user = $this->query('SELECT activo, bloqueado_hasta > UTC_TIMESTAMP(6) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$actor->value])->fetch();
            if (!$user || !$user['activo'] || $user['bloqueado'] || array_intersect(['ADMIN', 'TECNICO'], $this->roles($actor->value)) === []) {
                throw new HttpFailure(403, 'Tu cuenta no tiene permiso para agregar modelos.');
            }
            $typeId = $this->query('SELECT id FROM tipos_equipo WHERE codigo = ?', [$input->type->value])->fetchColumn();
            if ($typeId === false) { throw new \RuntimeException('CATALOG_TYPE_MISSING'); }
            $brandId = $this->ensureBrand($input->brand, $actor, $requestId);
            $insert = $this->query('INSERT INTO modelos (tipo_equipo_id, marca_id, nombre) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)', [$typeId, $brandId, $input->name]);
            $created = $insert->rowCount() === 1;
            $row = $this->query('SELECT m.id, m.nombre, m.activo, b.id AS marca_id, b.nombre AS marca FROM modelos m JOIN marcas b ON b.id = m.marca_id WHERE m.tipo_equipo_id = ? AND m.marca_id = ? AND m.nombre = ?', [$typeId, $brandId, $input->name])->fetch();
            if (!$row) { throw new \RuntimeException('CATALOG_MODEL_MISSING'); }
            $model = new CatalogModel((string) $row['id'], $row['nombre'], $row['marca'], (string) $row['marca_id'], $input->type, (bool) $row['activo']);
            if ($created) {
                $this->query('INSERT INTO auditoria_eventos (actor_usuario_id, accion, entidad, entidad_id, despues, solicitud_id) VALUES (?, ?, ?, ?, ?, ?)',
                    [$actor->value, 'MODELO_CREADO', 'modelos', $model->id, json_encode($model, JSON_THROW_ON_ERROR), $requestId]);
            }
            return new ModelCreated($model, $created);
        });
    }
    public function updateModel(UserId $actor, EntityId $id, ModelInput $input, bool $active, string $version, string $requestId): CatalogModel
    {
        try { return $this->transaction(function () use ($actor,$id,$input,$active,$version,$requestId): CatalogModel {
            $this->lockInventory(); $this->lockEditor($actor); $before=$this->modelRecord($id->value);
            if (!hash_equals($before->version,$version)) { throw new HttpFailure(409,'El modelo cambió. Recarga el catálogo antes de guardar.'); }
            if ($before->type!==$input->type && (int)$this->query('SELECT COUNT(*) FROM equipos WHERE modelo_id=?',[$id->value])->fetchColumn()>0) { throw new HttpFailure(409,'Este modelo ya tiene equipos. Crea otro modelo si necesitas un tipo diferente.'); }
            $brand=$this->ensureBrand($input->brand,$actor,$requestId);
            $type=$this->query('SELECT id FROM tipos_equipo WHERE codigo=?',[$input->type->value])->fetchColumn();
            if ($type===false) { throw new \RuntimeException('CATALOG_TYPE_MISSING'); }
            $this->query('UPDATE modelos SET nombre=?,marca_id=?,tipo_equipo_id=?,activo=? WHERE id=?',[$input->name,$brand,$type,(int)$active,$id->value]);
            $after=$this->modelRecord($id->value); $this->changeAudit('MODELO_ACTUALIZADO','modelos',$id->value,$actor,$before,$after,$requestId); return $after;
        }); } catch (\PDOException $e) { if (($e->errorInfo[1]??null)===1062) { throw new HttpFailure(409,'Ya existe ese modelo con la misma marca y tipo.'); } throw $e; }
    }
    private function catalogTable(string $kind): string
    {
        $table=['brands'=>'marcas','areas'=>'areas','locations'=>'ubicaciones'][$kind]??null;
        if ($table===null) { throw new HttpFailure(404,'Catálogo no encontrado.'); } return $table;
    }
    private function optionRecord(string $kind, EntityId $id): CatalogOption
    {
        $table=$this->catalogTable($kind);
        $r=$this->query('SELECT id,nombre'.($kind==='brands'?',NULL AS codigo,1 AS activo':',codigo,activo').' FROM '.$table.' WHERE id=?',[$id->value])->fetch();
        if (!$r) { throw new HttpFailure(404,'Registro no encontrado.'); }
        return new CatalogOption((string)$r['id'],$r['nombre'],$r['codigo'],(bool)$r['activo']);
    }
    public function createCatalogOption(UserId $actor, string $kind, string $name, string $requestId): array
    {
        return $this->transaction(function () use ($actor,$kind,$name,$requestId): array {
            $table=$this->catalogTable($kind); $this->lockInventory(); $this->lockEditor($actor);
            $existing=$this->query('SELECT id FROM '.$table.' WHERE nombre=? ORDER BY id LIMIT 1',[$name])->fetchColumn();
            if ($existing!==false) { return ['option'=>$this->optionRecord($kind,new EntityId((string)$existing)),'created'=>false]; }
            if ($kind==='brands') { $this->query('INSERT INTO marcas (nombre) VALUES (?)',[$name]); }
            else { $this->query('INSERT INTO '.$table.' (codigo,nombre) VALUES (?,?)',[($kind==='areas'?'AREA-':'UBIC-').strtoupper(bin2hex(random_bytes(8))),$name]); }
            $id=new EntityId($this->connection()->lastInsertId()); $after=$this->optionRecord($kind,$id);
            $this->changeAudit('CATALOGO_CREADO',$table,$id->value,$actor,null,$after,$requestId); return ['option'=>$after,'created'=>true];
        });
    }
    public function updateCatalogOption(UserId $actor, string $kind, EntityId $id, string $name, bool $active, string $version, string $requestId): CatalogOption
    {
        try { return $this->transaction(function () use ($actor,$kind,$id,$name,$active,$version,$requestId): CatalogOption {
            $table=$this->catalogTable($kind); $this->lockInventory(); $this->lockEditor($actor); $before=$this->optionRecord($kind,$id);
            if (!hash_equals($before->version,$version)) { throw new HttpFailure(409,'El registro cambió. Recarga el catálogo antes de guardar.'); }
            if ($kind==='brands') {
                if (!$active) { throw new HttpFailure(400,'Las marcas usadas se conservan; puedes cambiar su nombre.'); }
                $this->query('UPDATE marcas SET nombre=? WHERE id=?',[$name,$id->value]);
            } else { $this->query('UPDATE '.$table.' SET nombre=?,activo=? WHERE id=?',[$name,(int)$active,$id->value]); }
            $after=$this->optionRecord($kind,$id); $this->changeAudit('CATALOGO_ACTUALIZADO',$table,$id->value,$actor,$before,$after,$requestId); return $after;
        }); } catch (\PDOException $e) { if (($e->errorInfo[1]??null)===1062) { throw new HttpFailure(409,'Ya existe una marca con ese nombre.'); } throw $e; }
    }
    public function removeUnusedBrand(UserId $actor, EntityId $id, string $version, string $requestId): void
    {
        $this->transaction(function () use ($actor,$id,$version,$requestId): void {
            $this->lockInventory(); $this->lockEditor($actor,true); $before=$this->optionRecord('brands',$id);
            if (!hash_equals($before->version,$version)) { throw new HttpFailure(409,'La marca cambió. Recarga antes de eliminarla.'); }
            if ((int)$this->query('SELECT COUNT(*) FROM modelos WHERE marca_id=?',[$id->value])->fetchColumn()>0) { throw new HttpFailure(409,'La marca tiene modelos y debe conservarse.'); }
            $this->query('DELETE FROM marcas WHERE id=?',[$id->value]); $this->changeAudit('MARCA_ELIMINADA','marcas',$id->value,$actor,$before,null,$requestId);
        });
    }
}
function catalogVersion(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^[a-f0-9]{64}$/D',$value)) { throw new HttpFailure(400,'Recarga el catálogo antes de editar.'); } return $value;
}
function handleCatalogManagement(string $method, string $path, array $body, CatalogManager $repo, UserId $actor, string $requestId): array
{
    if ($method==='PATCH' && preg_match('#^/catalogs/models/([^/]+)$#D',$path,$m)) {
        exactFields($body,['name','brand','type','active','version']);
        if (!is_bool($body['active'])) { throw new HttpFailure(400,'Estado inválido.'); }
        $input=ModelInput::parse(array_intersect_key($body,array_flip(['name','brand','type'])));
        return [200,$repo->updateModel($actor,new EntityId($m[1]),$input,$body['active'],catalogVersion($body['version']),$requestId)];
    }
    if ($method==='POST' && preg_match('#^/catalogs/(brands|areas|locations)$#D',$path,$m)) {
        exactFields($body,['name']); $max=['brands'=>100,'areas'=>120,'locations'=>160][$m[1]];
        $result=$repo->createCatalogOption($actor,$m[1],dataText($body['name'],$max),$requestId); return [$result['created']?201:200,$result];
    }
    if ($method==='PATCH' && preg_match('#^/catalogs/(brands|areas|locations)/([^/]+)$#D',$path,$m)) {
        exactFields($body,['name','active','version']); if (!is_bool($body['active'])) { throw new HttpFailure(400,'Estado inválido.'); }
        $max=['brands'=>100,'areas'=>120,'locations'=>160][$m[1]];
        return [200,$repo->updateCatalogOption($actor,$m[1],new EntityId($m[2]),dataText($body['name'],$max),$body['active'],catalogVersion($body['version']),$requestId)];
    }
    if ($method==='POST' && preg_match('#^/catalogs/brands/([^/]+)/remove$#D',$path,$m)) {
        exactFields($body,['version']); $repo->removeUnusedBrand($actor,new EntityId($m[1]),catalogVersion($body['version']),$requestId); return [204,null];
    }
    throw new HttpFailure(404,'Recurso no encontrado.');
}
