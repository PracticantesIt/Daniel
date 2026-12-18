<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/* Entrada validada de equipos y su registro para la API. */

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
