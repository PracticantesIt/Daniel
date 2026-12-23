<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/Admins.php';
require_once __DIR__ . '/Catalogs.php';
require_once __DIR__ . '/Data.php';
require_once __DIR__ . '/Equipment.php';
require_once __DIR__ . '/EquipmentTracking.php';
require_once __DIR__ . '/Assets.php';
require_once __DIR__ . '/History.php';
require_once __DIR__ . '/Knowledge.php';
require_once __DIR__ . '/Custody.php';
require_once __DIR__ . '/AttentionDigest.php';
require_once __DIR__ . '/PhysicalCount.php';

interface AuthRepository
{
    public function ping(): void;
    public function consumeLimit(string $key, int $window, int $maximum): bool;
    public function findUser(string $username): ?array;
    public function loginFailure(string $username, string $requestId): void;
    public function startSession(array $user, string $hash, ?string $oldHash, string $requestId): ?array;
    public function findSession(string $hash, bool $renew = false): ?array;
    public function endSession(string $hash, array $user, string $requestId): void;
    public function changePassword(string $id, string $expectedHash, string $nextHash, string $requestId): bool;
}

final class DatabaseRepository implements AuthRepository, AdminRepository, CatalogManager, EquipmentRepository, EquipmentTrackingRepository, AssetRepository, HistoryRepository, KnowledgeRepository, CustodyRepository, PhysicalCountRepository
{
    use ManagesAdmins;
    use ReadsCatalogs;
    use WritesData;
    use ManagesEquipment;
    use ReadsEquipmentTracking;
    use ManagesAssets;
    use ManagesAssetDepartures;
    use ReadsHistory;
    use ManagesKnowledge;
    use ManagesCustody;
    use StoresSignedCustody;
    use StoresMovementEvidence;
    use ManagesAssetReturns;
    use ReadsAssetTrace;
    use ReadsAttentionRecipients;
    use ManagesPhysicalCounts;
    private ?\PDO $pdo = null;
    public function __construct(private array $config) {}

    private function connection(): \PDO
    {
        if ($this->pdo !== null) { return $this->pdo; }
        $c = $this->config;
        if (!is_string($c['host'] ?? null) || preg_match('/[;\x00]/', $c['host']) ||
            !is_string($c['database'] ?? null) || preg_match('/[;\x00]/', $c['database']) ||
            empty($c['host']) || empty($c['user']) || empty($c['password']) || empty($c['database'])) {
            throw new \RuntimeException('DB_CONFIG');
        }
        $options = [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_EMULATE_PREPARES => false,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_TIMEOUT => 10];
        if ($c['ssl'] ?? false) {
            if (empty($c['ssl_ca'])) { throw new \RuntimeException('DB_SSL_CA'); }
            $options[\PDO::MYSQL_ATTR_SSL_CA] = $c['ssl_ca'];
            $options[\PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] = true;
        }
        $port = (int) ($c['port'] ?? 3306);
        if ($port < 1 || $port > 65535) { throw new \RuntimeException('DB_PORT'); }
        $pdo = new \PDO('mysql:host=' . $c['host'] . ';port=' . $port . ';dbname=' . $c['database'] . ';charset=utf8mb4',
            $c['user'], $c['password'], $options);
        $pdo->exec("SET SESSION time_zone = '+00:00'");
        $pdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
        return $this->pdo = $pdo;
    }

    private function query(string $sql, array $values = []): \PDOStatement
    {
        $statement = $this->connection()->prepare($sql);
        $statement->execute($values);
        return $statement;
    }
    private function transaction(callable $action): mixed
    {
        $pdo = $this->connection();
        $pdo->beginTransaction();
        try { $result = $action(); $pdo->commit(); return $result; }
        catch (\Throwable $error) { if ($pdo->inTransaction()) { $pdo->rollBack(); } throw $error; }
    }
    private function roles(string $id): array
    {
        return $this->query('SELECT r.codigo FROM roles r JOIN usuario_roles ur ON ur.rol_id = r.id WHERE ur.usuario_id = ? ORDER BY r.codigo', [$id])->fetchAll(\PDO::FETCH_COLUMN);
    }
    private function audit(string $action, ?string $actor, ?string $id, ?array $data, string $requestId): void
    {
        $this->query('INSERT INTO auditoria_eventos (actor_usuario_id, accion, entidad, entidad_id, despues, solicitud_id) VALUES (?, ?, ?, ?, ?, ?)',
            [$actor, $action, 'usuarios', $id, $data === null ? null : json_encode($data, JSON_THROW_ON_ERROR), $requestId]);
    }
    public function initializeNewDatabaseAdmin(string $username, string $hash, string $requestId): ?array
    {
        return $this->transaction(function () use ($username,$hash,$requestId): ?array {
            $this->lockInventory();
            if ($this->query('SELECT id FROM usuarios LIMIT 1 FOR UPDATE')->fetchColumn() !== false) {
                $current = $this->findUser($username);
                return $current && hash_equals($current['password_hash'],$hash) ? $current : null;
            }
            $role = $this->query("SELECT id FROM roles WHERE codigo='ADMIN'")->fetchColumn();
            if ($role === false) { throw new \RuntimeException('INITIAL_ADMIN_ROLE'); }
            $this->query('INSERT INTO usuarios (nombre_usuario,password_hash) VALUES (?,?)',[$username,$hash]);
            $id = $this->connection()->lastInsertId();
            $this->query('INSERT INTO usuario_roles (usuario_id,rol_id) VALUES (?,?)',[$id,(string)$role]);
            $this->audit('ADMIN_INICIAL_CREADO',$id,$id,['nombre_usuario'=>$username],$requestId);
            return $this->findUser($username);
        });
    }
    public function ping(): void
    {
        foreach (['usuarios', 'usuario_roles', 'roles', 'sesiones_usuario', 'auth_limites', 'auditoria_eventos'] as $table) {
            $this->query('SELECT 1 FROM ' . $table . ' LIMIT 1')->fetchAll();
        }
    }
    public function consumeLimit(string $key, int $window, int $maximum): bool
    {
        return $this->transaction(function () use ($key, $window, $maximum) {
            $this->query('INSERT INTO auth_limites (clave_hash, ventana, intentos) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE intentos = LEAST(intentos + 1, 1000000)', [$key, $window]);
            return (int) $this->query('SELECT intentos FROM auth_limites WHERE clave_hash = ? AND ventana = ?', [$key, $window])->fetchColumn() <= $maximum;
        });
    }
    public function findUser(string $username): ?array
    {
        return $this->query('SELECT id, nombre_usuario, password_hash, activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE nombre_usuario = ? LIMIT 1', [$username])->fetch() ?: null;
    }
    public function loginFailure(string $username, string $requestId): void
    {
        $this->audit('AUTH_LOGIN_FAILED', null, null, ['nombre_usuario' => $username], $requestId);
    }
    public function startSession(array $user, string $hash, ?string $oldHash, string $requestId): ?array
    {
        return $this->transaction(function () use ($user, $hash, $oldHash, $requestId) {
            $current = $this->query('SELECT id, nombre_usuario, password_hash, activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$user['id']])->fetch();
            if (!$current || !$current['activo'] || $current['bloqueado'] || !hash_equals($current['password_hash'], $user['password_hash'])) { return null; }
            if ($oldHash !== null) { $this->query('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revocada_en IS NULL', [$oldHash]); }
            $this->query('INSERT INTO sesiones_usuario (token_hash, usuario_id, expira_en) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? DAY))', [$hash, $current['id'], SESSION_COOKIE_DAYS]);
            $this->query('UPDATE usuarios SET ultimo_acceso_en = UTC_TIMESTAMP(6) WHERE id = ?', [$current['id']]);
            $this->audit('AUTH_LOGIN', (string) $current['id'], (string) $current['id'], null, $requestId);
            $current['roles'] = $this->roles((string) $current['id']);
            return $current;
        });
    }
    public function findSession(string $hash, bool $renew = false): ?array
    {
        // Conserva las reglas anteriores solo para tokens emitidos por ocho horas y aún sin renovar.
        // Los roles viajan en la misma consulta y la actividad se escribe como máximo una vez por minuto:
        // varias solicitudes simultáneas de una pantalla ya no compiten por actualizar la misma fila.
        $user = $this->query('SELECT u.id, u.nombre_usuario,
            s.expira_en <= DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? DAY) AS renewal_due,
            s.ultima_actividad_en <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? SECOND) AS activity_due,
            (SELECT GROUP_CONCAT(r.codigo ORDER BY r.codigo SEPARATOR \',\') FROM roles r JOIN usuario_roles ur ON ur.rol_id = r.id WHERE ur.usuario_id = u.id) AS role_list
            FROM sesiones_usuario s JOIN usuarios u ON u.id = s.usuario_id '
            . 'WHERE s.token_hash = ? AND s.revocada_en IS NULL AND s.expira_en > UTC_TIMESTAMP(6) '
            . 'AND (s.expira_en > DATE_ADD(s.creada_en, INTERVAL 8 HOUR) OR s.ultima_actividad_en > DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 30 MINUTE)) '
            . 'AND u.activo = 1 AND (u.bloqueado_hasta IS NULL OR u.bloqueado_hasta <= UTC_TIMESTAMP(6))', [SESSION_COOKIE_DAYS - 1, SESSION_ACTIVITY_SECONDS, $hash])->fetch();
        if (!$user) { return null; }
        if ($renew) {
            $this->query('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6), expira_en = DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? DAY) WHERE token_hash = ? AND revocada_en IS NULL', [SESSION_COOKIE_DAYS, $hash]);
        } elseif ((int) $user['activity_due'] === 1) {
            $this->query('UPDATE sesiones_usuario SET ultima_actividad_en = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revocada_en IS NULL', [$hash]);
        }
        $user['roles'] = $user['role_list'] === null ? [] : explode(',', (string) $user['role_list']);
        unset($user['role_list'], $user['activity_due']);
        return $user;
    }
    public function endSession(string $hash, array $user, string $requestId): void
    {
        $this->transaction(function () use ($hash, $user, $requestId) {
            $this->query('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE token_hash = ?', [$hash]);
            $this->audit('AUTH_LOGOUT', (string) $user['id'], (string) $user['id'], null, $requestId);
        });
    }
    public function changePassword(string $id, string $expectedHash, string $nextHash, string $requestId): bool
    {
        return $this->transaction(function () use ($id, $expectedHash, $nextHash, $requestId) {
            $current = $this->query('SELECT password_hash, activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$id])->fetch();
            if (!$current || !$current['activo'] || $current['bloqueado'] || !hash_equals($current['password_hash'], $expectedHash)) { return false; }
            $this->query('UPDATE usuarios SET password_hash = ?, password_actualizado_en = UTC_TIMESTAMP(6) WHERE id = ?', [$nextHash, $id]);
            $this->query('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE usuario_id = ? AND revocada_en IS NULL', [$id]);
            $this->audit('AUTH_PASSWORD_CHANGED', $id, $id, null, $requestId);
            return true;
        });
    }
    public function cleanup(): void
    {
        $this->query('DELETE FROM sesiones_usuario WHERE expira_en < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 7 DAY) OR revocada_en < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 7 DAY)');
        $this->query('DELETE FROM auth_limites WHERE ventana < ?', [(int) floor(time() / 900) - 96]);
    }
}
