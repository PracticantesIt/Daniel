<?php
declare(strict_types=1);
define('INVENTARIO_BOOTSTRAPPED', true);
require dirname(__DIR__) . '/api/private/src/Repository.php';
require dirname(__DIR__) . '/api/private/src/Auth.php';

const TEST_PASSWORD = 'Frase de prueba para compatibilidad 2026!';
// Generado con node-argon2, no corresponde a una cuenta real.
const NODE_HASH = '$argon2id$v=19$m=65536,t=3,p=1$DwF49D5/IJW74aub2YPjoA$L9bEx0FlOc64NsVv4Ja9igZVFeMOZsUV3HauwPVOhJE';
function check(bool $condition, string $message): void { if (!$condition) { throw new RuntimeException($message); } }
function config(bool $production = false): array
{
    return ['production' => $production, 'base_path' => '/Daniel/inventarioIt/', 'origin' => 'https://inventario.example',
        'session_secret' => str_repeat('fixture-', 8), 'dummy_hash' => NODE_HASH];
}
function callApi(Inventory\AuthRepository $repo, string $path, array $body = [], ?array $session = null, array $overrides = [], ?array $settings = null, ?callable $logger = null): array
{
    $settings ??= config();
    $request = ['method' => in_array($path, ['/auth/me', '/health'], true) ? 'GET' : 'POST', 'path' => $path,
        'headers' => ['origin' => 'https://inventario.example', 'content-type' => 'application/json'],
        'host' => 'inventario.example', 'ip' => '127.0.0.1', 'cookies' => [], 'body' => json_encode((object) $body, JSON_THROW_ON_ERROR)];
    if ($session !== null) {
        $request['cookies'][Inventory\cookieName($settings)] = token($session);
        $request['headers']['x-csrf-token'] = $session['body']['csrfToken'];
    }
    return Inventory\handle(array_replace_recursive($request, $overrides), $repo, $settings, $logger);
}
function login(Inventory\AuthRepository $repo, ?array $session = null, ?array $settings = null): array
{
    return callApi($repo, '/auth/login', ['username' => 'TEST-ADMIN', 'password' => TEST_PASSWORD], $session, [], $settings);
}
function token(array $response): string { return explode('=', explode(';', $response['headers']['Set-Cookie'])[0], 2)[1]; }
function scenario(string $name, callable $run): void
{
    try { $run(); echo "OK: $name\n"; }
    catch (Throwable $error) { fwrite(STDERR, "FALLO: $name: " . $error->getMessage() . "\n"); exit(1); }
}

class MemoryRepository implements Inventory\AuthRepository
{
    public array $user = ['id' => '1', 'nombre_usuario' => 'test-admin', 'password_hash' => NODE_HASH, 'activo' => 1, 'bloqueado' => 0, 'roles' => ['ADMIN']];
    public array $sessions = [];
    public array $limits = [];
    public array $events = [];
    public bool $fail = false;
    public bool $changedDuringLogin = false;
    public function ping(): void { if ($this->fail) { throw new RuntimeException('SQL secreto privado'); } }
    public function consumeLimit(string $key, int $window, int $maximum): bool
    {
        $id = bin2hex($key) . ':' . $window;
        $this->limits[$id] = ($this->limits[$id] ?? 0) + 1;
        return $this->limits[$id] <= $maximum;
    }
    public function findUser(string $username): ?array { $this->ping(); return strtolower($username) === 'test-admin' ? $this->user : null; }
    public function loginFailure(string $username, string $requestId): void { $this->events[] = 'failure'; }
    public function startSession(array $user, string $hash, ?string $oldHash, string $requestId): ?array
    {
        if ($this->changedDuringLogin) { return null; }
        if ($oldHash !== null) { unset($this->sessions[bin2hex($oldHash)]); }
        $this->sessions[bin2hex($hash)] = true; $this->events[] = 'login'; return $this->user;
    }
    public function findSession(string $hash, bool $renew = false): ?array { return isset($this->sessions[bin2hex($hash)]) && $this->user['activo'] && !$this->user['bloqueado'] ? $this->user : null; }
    public function endSession(string $hash, array $user, string $requestId): void { unset($this->sessions[bin2hex($hash)]); $this->events[] = 'logout'; }
    public function changePassword(string $id, string $expectedHash, string $nextHash, string $requestId): bool
    {
        if ($id !== $this->user['id'] || $expectedHash !== $this->user['password_hash']) { return false; }
        $this->user['password_hash'] = $nextHash; $this->sessions = []; $this->events[] = 'password'; return true;
    }
}
