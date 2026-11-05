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
    public function __construct(public readonly string $id, public readonly string $name,
        public readonly ?string $code, public readonly bool $active) {}
}
final class CatalogModel
{
    public function __construct(public readonly string $id, public readonly string $name,
        public readonly string $brand, public readonly string $brandId, public readonly EquipmentType $type, public readonly bool $active) {}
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
    public function catalogs(): CatalogCollection
    {
        $models = array_map(static fn(array $row): CatalogModel => new CatalogModel((string) $row['id'], $row['nombre'],
            $row['marca'], (string) $row['marca_id'], EquipmentType::from($row['tipo']), (bool) $row['activo']),
            $this->query('SELECT m.id, m.nombre, m.activo, m.marca_id, b.nombre AS marca, t.codigo AS tipo FROM modelos m JOIN marcas b ON b.id = m.marca_id JOIN tipos_equipo t ON t.id = m.tipo_equipo_id ORDER BY t.codigo, b.nombre, m.nombre')->fetchAll());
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
            $user = $this->query('SELECT activo, bloqueado_hasta > UTC_TIMESTAMP(6) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$actor->value])->fetch();
            if (!$user || !$user['activo'] || $user['bloqueado'] || array_intersect(['ADMIN', 'TECNICO'], $this->roles($actor->value)) === []) {
                throw new HttpFailure(403, 'Tu cuenta no tiene permiso para agregar modelos.');
            }
            $typeId = $this->query('SELECT id FROM tipos_equipo WHERE codigo = ?', [$input->type->value])->fetchColumn();
            if ($typeId === false) { throw new \RuntimeException('CATALOG_TYPE_MISSING'); }
            $this->query('INSERT INTO marcas (nombre) VALUES (?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)', [$input->brand]);
            $brandId = $this->query('SELECT id FROM marcas WHERE nombre = ?', [$input->brand])->fetchColumn();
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
}
