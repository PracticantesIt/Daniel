<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class HttpFailure extends \RuntimeException
{
    public function __construct(public int $status, string $message, public array $headers = []) { parent::__construct($message); }
}
const SESSION_COOKIE_DAYS = 400;
/** La actividad de la sesión se guarda como máximo una vez por este intervalo; la inactividad se mide en minutos. */
const SESSION_ACTIVITY_SECONDS = 60;

function base64url(string $value): string { return rtrim(strtr(base64_encode($value), '+/', '-_'), '='); }
function publicUser(array $user): array { return ['id' => (string) $user['id'], 'nombre_usuario' => $user['nombre_usuario'], 'roles' => $user['roles'] ?? []]; }
function validPassword(mixed $value): bool
{
    if (!is_string($value) || strlen($value) > 512) { return false; }
    $length = preg_match_all('/./us', $value);
    return $length !== false && $length >= 8 && $length <= 128;
}
function createPassword(string $password): string
{
    return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 65536, 'time_cost' => 3, 'threads' => 1]);
}
function csrf(array $config, string $token): string { return base64url(hash_hmac('sha256', $token, $config['session_secret'], true)); }
function cookieName(array $config): string
{
    $name = $config['production'] ? '__Secure-grammer_session' : 'grammer_session';
    return ($config['database_key'] ?? '') === 'nueva' ? $name . '_nueva' : $name;
}
function cookieHeader(array $config, string $token, bool $clear = false): string
{
    return cookieName($config) . '=' . $token . '; Path=' . ($config['cookie_path'] ?? $config['base_path']) . '; Max-Age=' . ($clear ? 0 : SESSION_COOKIE_DAYS * 86400)
        . ($clear ? '; Expires=Thu, 01 Jan 1970 00:00:00 GMT' : '')
        . ($config['production'] ? '; Secure' : '') . '; HttpOnly; SameSite=Strict';
}
function origin(array $config, array $request): string
{
    if (!empty($config['origin'])) { return $config['origin']; }
    $host = $request['host'] ?? '';
    if (!is_string($host) || !preg_match('/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?$/D', $host)) {
        throw new HttpFailure(400, 'Solicitud invalida.');
    }
    return ($config['production'] ? 'https://' : 'http://') . $host;
}
function limit(AuthRepository $repo, array $config, string $scope, string $value, int $maximum): void
{
    $key = hash_hmac('sha256', 'rate:' . $scope . ':' . $value, $config['session_secret'], true);
    if (!$repo->consumeLimit($key, (int) floor(time() / 900), $maximum)) {
        throw new HttpFailure(429, 'Demasiados intentos. Espera unos minutos antes de volver a intentar.', ['Retry-After' => (string) (900 - time() % 900)]);
    }
}
function fields(array $body, array $keys): bool
{
    if (count($body) !== count($keys)) { return false; }
    foreach ($keys as $key) { if (!isset($body[$key]) || !is_string($body[$key])) { return false; } }
    return true;
}
function passwordInput(mixed $value): bool { return is_string($value) && strlen($value) > 0 && strlen($value) <= 512; }

/** Usuario de la sesión del token, o null si no hay sesión vigente. */
function sessionUser(AuthRepository $repo, ?string $token, bool $renew = false): ?array
{
    return $token === null ? null : $repo->findSession(hash('sha256', $token, true), $renew);
}
/** Usuario de la sesión del token; responde 401 si no hay sesión vigente. */
function requireSession(AuthRepository $repo, ?string $token): array
{
    $user = sessionUser($repo, $token);
    if ($user === null) { throw new HttpFailure(401, 'Inicia sesión para continuar.'); }
    return $user;
}
/** Compara el encabezado X-CSRF-Token con el derivado del token de sesión; responde 403 si no coincide. */
function requireCsrf(array $config, string $token, array $request): void
{
    if (!hash_equals(csrf($config, $token), $request['headers']['x-csrf-token'] ?? '')) {
        throw new HttpFailure(403, 'La validación de seguridad expiró. Actualiza la página.');
    }
}
/** Administradores y técnicos pueden modificar el inventario. */
function isEditor(array $user): bool { return array_intersect(['ADMIN', 'TECNICO'], $user['roles']) !== []; }

require_once __DIR__ . '/Router.php';
require_once __DIR__ . '/Controllers.php';
