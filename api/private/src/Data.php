<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class EntityId
{
    public function __construct(public readonly string $value)
    {
        if (!preg_match('/^[1-9][0-9]{0,19}$/D', $value) || (strlen($value) === 20 && strcmp($value, '18446744073709551615') > 0)) {
            throw new HttpFailure(400, 'Identificador inválido.');
        }
    }
    public static function parse(mixed $value): self { if (!is_string($value)) { throw new HttpFailure(400, 'Identificador inválido.'); } return new self($value); }
    public static function optional(mixed $value): ?self { return $value === null ? null : self::parse($value); }
}
function exactFields(array $body, array $expected): void
{
    if (count($body) !== count($expected) || array_diff($expected, array_keys($body)) !== []) { throw new HttpFailure(400, 'Revisa los campos enviados.'); }
}
function dataText(mixed $value, int $maximum, bool $multiline = false): string
{
    if (!is_string($value) || !preg_match('//u', $value) || preg_match($multiline ? '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u' : '/[\p{Cc}\p{Cf}]/u', $value)) {
        throw new HttpFailure(400, 'Introduce texto válido sin caracteres de control.');
    }
    $value = $multiline ? trim(str_replace("\r\n", "\n", $value)) : trim(preg_replace('/\s+/u', ' ', $value));
    $length = preg_match_all('/./us', $value);
    if ($length < 1 || $length > $maximum) { throw new HttpFailure(400, 'Un campo está vacío o supera la longitud permitida (' . $maximum . ').'); }
    return $value;
}
function optionalText(mixed $value, int $maximum, bool $multiline = false): ?string
{
    if ($value === null || is_string($value) && trim($value) === '') { return null; }
    return dataText($value, $maximum, $multiline);
}
function dataVersion(mixed $value): string
{
    if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/D', $value)) { throw new HttpFailure(400, 'Recarga los datos antes de editar.'); }
    return $value;
}
function queryFields(array $query, array $allowed): void { if (array_diff(array_keys($query), $allowed) !== []) { throw new HttpFailure(400, 'Filtros inválidos.'); } }
function queryText(array $query, string $key, int $maximum = 120, string $default = ''): string
{
    $value = $query[$key] ?? $default;
    if (!is_string($value) || strlen($value) > $maximum * 4 || !preg_match('//u', $value) || preg_match('/[\p{Cc}\p{Cf}]/u', $value) || preg_match_all('/./us', $value) > $maximum) { throw new HttpFailure(400, 'Filtros inválidos.'); }
    return trim($value);
}
function queryPage(array $query): int
{
    $value = $query['page'] ?? '1';
    if (!is_string($value) || !preg_match('/^[1-9][0-9]{0,4}$/D', $value)) { throw new HttpFailure(400, 'Página inválida.'); }
    return (int) $value;
}
function searchLike(string $value): string { return '%' . str_replace(['=', '%', '_'], ['==', '=%', '=_'], $value) . '%'; }

trait WritesData
{
    private function lockEditor(UserId $actor, bool $adminOnly = false): void
    {
        $user = $this->query('SELECT activo, bloqueado_hasta > UTC_TIMESTAMP(6) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$actor->value])->fetch();
        $allowed = $adminOnly ? ['ADMIN'] : ['ADMIN', 'TECNICO'];
        if (!$user || !$user['activo'] || $user['bloqueado'] || array_intersect($allowed, $this->roles($actor->value)) === []) { throw new HttpFailure(403, 'Tu cuenta no tiene permiso para realizar este cambio.'); }
    }
    private function lockInventory(): void
    {
        // A short, consistent mutex also covers two simultaneous upserts of a previously unknown identity.
        $this->query('SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE')->fetchAll();
    }
    private function changeAudit(string $action, string $entity, string $id, ?UserId $actor, mixed $before, mixed $after, string $requestId, ?string $equipmentId = null, ?string $reason = null): void
    {
        $this->query('INSERT INTO auditoria_eventos (actor_usuario_id, equipo_id, accion, entidad, entidad_id, antes, despues, motivo, solicitud_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$actor?->value, $equipmentId, $action, $entity, $id, $before === null ? null : json_encode($before, JSON_THROW_ON_ERROR),
                $after === null ? null : json_encode($after, JSON_THROW_ON_ERROR), $reason, $requestId]);
    }
}
