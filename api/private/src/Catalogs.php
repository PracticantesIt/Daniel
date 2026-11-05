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
}
