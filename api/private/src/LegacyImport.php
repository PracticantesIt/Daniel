<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

final class LegacyImport
{
    public function __construct(private readonly \PDO $pdo) {}
    private static function text(mixed $value, int $maximum): string
    {
        if (!is_string($value) || str_contains($value, "\0") || trim($value) === '' ||
            ($length = preg_match_all('/./us', $value)) === false || $length > $maximum) {
            throw new \InvalidArgumentException('INVALID_IMPORT_TEXT');
        }
        return $value;
    }
    public static function validate(array $data): void
    {
        if (!is_string($data['version'] ?? null) || !preg_match('/^bd-inv-[a-z0-9-]{1,48}$/D', $data['version']) ||
            !is_string($data['sourceSha256'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D', $data['sourceSha256']) || !is_array($data['catalogs'] ?? null)) {
            throw new \InvalidArgumentException('INVALID_IMPORT_SOURCE');
        }
        $catalogs = $data['catalogs'];
        foreach (['areas', 'locations', 'brands', 'models'] as $key) {
            if (!is_array($catalogs[$key] ?? null) || !array_is_list($catalogs[$key]) || count($catalogs[$key]) > 1000) {
                throw new \InvalidArgumentException('INVALID_IMPORT_CATALOG');
            }
        }
        foreach (['areas' => 120, 'locations' => 160] as $key => $maximum) {
            foreach ($catalogs[$key] as $row) {
                if (!is_array($row) || !is_string($row['code'] ?? null) || !preg_match('/^BDINV_[AU]_[0-9]{1,20}$/D', $row['code'])) throw new \InvalidArgumentException('INVALID_IMPORT_CODE');
                self::text($row['name'] ?? null, $maximum);
            }
        }
        foreach ($catalogs['brands'] as $brand) self::text($brand, 100);
        foreach ($catalogs['models'] as $row) {
            if (!is_array($row) || !in_array($row['type'] ?? null, ['LAPTOP', 'PC', 'TELEFONO', 'OTRO'], true)) throw new \InvalidArgumentException('INVALID_IMPORT_TYPE');
            self::text($row['name'] ?? null, 150); self::text($row['brand'] ?? null, 100);
            if (!in_array($row['brand'], $catalogs['brands'], true)) throw new \InvalidArgumentException('INVALID_IMPORT_BRAND_REFERENCE');
        }
        if (!is_array($data['users'] ?? null) || !array_is_list($data['users']) || count($data['users']) > 200) throw new \InvalidArgumentException('INVALID_IMPORT_USERS');
        $seen = [];
        foreach ($data['users'] as $row) {
            if (!is_array($row) || !is_string($row['username'] ?? null) || !preg_match('/^[A-Za-z0-9._-]{1,64}$/D', $row['username']) ||
                !in_array($row['role'] ?? null, ['ADMIN', 'TECNICO', 'LECTOR'], true) || !is_string($row['hash'] ?? null) ||
                (password_get_info($row['hash'])['algoName'] ?? '') !== 'argon2id' || array_key_exists('password', $row)) {
                throw new \InvalidArgumentException('INVALID_IMPORT_USER');
            }
            $key = strtolower($row['username']);
            if (isset($seen[$key])) throw new \InvalidArgumentException('DUPLICATE_IMPORT_USER');
            $seen[$key] = true;
        }
    }
    private function query(string $sql, array $values = []): \PDOStatement
    {
        $statement = $this->pdo->prepare($sql); $statement->execute($values); return $statement;
    }
    private function fingerprint(array $data): string
    {
        // Hash salts can change when an export is regenerated; identity is based on
        // the immutable source ZIP and the explicit catalogue/user mapping policy.
        $users = array_map(static fn(array $row): array => ['username' => $row['username'], 'role' => $row['role']], $data['users']);
        return hash('sha256', json_encode([$data['sourceSha256'], $data['catalogs'], $users], JSON_THROW_ON_ERROR));
    }
    private function protectedCounts(): array
    {
        $counts = [];
        foreach (['responsables', 'equipos', 'asignaciones', 'equipo_imeis'] as $table) $counts[$table] = (int) $this->query('SELECT COUNT(*) FROM ' . $table)->fetchColumn();
        return $counts;
    }
    public function apply(array $data): array
    {
        self::validate($data);
        if ($this->pdo->inTransaction()) throw new \RuntimeException('IMPORT_REQUIRES_OWN_TRANSACTION');
        $database = $this->query('SELECT DATABASE()')->fetchColumn();
        if (!is_string($database) || $database === '') throw new \RuntimeException('IMPORT_DATABASE_NOT_SELECTED');
        $lock = 'inv_legacy_' . substr(hash('sha256', $database), 0, 40);
        if ((int) $this->query('SELECT GET_LOCK(?, 15)', [$lock])->fetchColumn() !== 1) throw new \RuntimeException('IMPORT_BUSY');
        try {
            $this->pdo->beginTransaction();
            $fingerprint = $this->fingerprint($data);
            $previous = $this->query("SELECT despues FROM auditoria_eventos WHERE entidad = 'migraciones' AND entidad_id = ? AND accion = 'LEGACY_IMPORTED' ORDER BY id DESC LIMIT 1", [$data['version']])->fetchColumn();
            if ($previous !== false) {
                $result = json_decode($previous, true, 512, JSON_THROW_ON_ERROR);
                if (!hash_equals($result['fingerprint'] ?? '', $fingerprint)) throw new \RuntimeException('IMPORT_VERSION_SOURCE_MISMATCH');
                $this->pdo->commit(); return $result + ['alreadyApplied' => true];
            }
            // Share the admin mutation mutex with the Admins module.
            $roles = $this->query('SELECT id, codigo FROM roles ORDER BY id FOR UPDATE')->fetchAll(\PDO::FETCH_KEY_PAIR);
            $roleIds = array_flip($roles);
            foreach (['ADMIN', 'TECNICO', 'LECTOR'] as $role) if (!isset($roleIds[$role])) throw new \RuntimeException('IMPORT_ROLES_MISSING');
            $existing = $this->query('SELECT id, nombre_usuario, password_hash, activo FROM usuarios ORDER BY id FOR UPDATE')->fetchAll(\PDO::FETCH_ASSOC);
            $existingRoles = [];
            foreach ($existing as $row) $existingRoles[(string) $row['id']] = $this->query('SELECT rol_id FROM usuario_roles WHERE usuario_id = ? ORDER BY rol_id', [(string) $row['id']])->fetchAll(\PDO::FETCH_COLUMN);
            $protected = $this->protectedCounts();
            $catalogs = $data['catalogs']; $inserted = ['areas' => 0, 'locations' => 0, 'brands' => 0, 'models' => 0];
            foreach (['areas' => 'areas', 'locations' => 'ubicaciones'] as $key => $table) {
                foreach ($catalogs[$key] as $row) {
                    $inserted[$key] += $this->query('INSERT INTO ' . $table . ' (codigo, nombre) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM ' . $table . ' WHERE codigo = ? OR nombre = ?)', [$row['code'], $row['name'], $row['code'], $row['name']])->rowCount();
                    if (!$this->query('SELECT id FROM ' . $table . ' WHERE nombre = ? LIMIT 1', [$row['name']])->fetchColumn()) throw new \RuntimeException('IMPORT_CATALOG_CODE_CONFLICT');
                }
            }
            foreach ($catalogs['brands'] as $brand) $inserted['brands'] += $this->query('INSERT INTO marcas (nombre) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM marcas WHERE nombre = ?)', [$brand, $brand])->rowCount();
            foreach ($catalogs['models'] as $row) {
                $typeId = $this->query('SELECT id FROM tipos_equipo WHERE codigo = ?', [$row['type']])->fetchColumn();
                $brandId = $this->query('SELECT id FROM marcas WHERE nombre = ?', [$row['brand']])->fetchColumn();
                if ($typeId === false || $brandId === false) throw new \RuntimeException('IMPORT_MODEL_REFERENCE_MISSING');
                $inserted['models'] += $this->query('INSERT INTO modelos (tipo_equipo_id, marca_id, nombre) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM modelos WHERE tipo_equipo_id = ? AND marca_id = ? AND nombre = ?)', [$typeId, $brandId, $row['name'], $typeId, $brandId, $row['name']])->rowCount();
            }
            $created = []; $skipped = [];
            foreach ($data['users'] as $row) {
                $found = $this->query('SELECT nombre_usuario FROM usuarios WHERE nombre_usuario = ?', [$row['username']])->fetchColumn();
                if ($found !== false) { $skipped[] = $found; continue; }
                $this->query('INSERT INTO usuarios (nombre_usuario, password_hash) VALUES (?, ?)', [$row['username'], $row['hash']]);
                $userId = $this->pdo->lastInsertId();
                $this->query('INSERT INTO usuario_roles (usuario_id, rol_id) VALUES (?, ?)', [$userId, $roleIds[$row['role']]]);
                $created[] = $row['username'];
            }
            foreach ($existing as $before) {
                $after = $this->query('SELECT id, nombre_usuario, password_hash, activo FROM usuarios WHERE id = ?', [(string) $before['id']])->fetch(\PDO::FETCH_ASSOC);
                $afterRoles = $this->query('SELECT rol_id FROM usuario_roles WHERE usuario_id = ? ORDER BY rol_id', [(string) $before['id']])->fetchAll(\PDO::FETCH_COLUMN);
                if ($after !== $before || $afterRoles !== $existingRoles[(string) $before['id']]) throw new \RuntimeException('IMPORT_EXISTING_ACCOUNT_CHANGED');
            }
            if ($protected !== $this->protectedCounts()) throw new \RuntimeException('IMPORT_PROTECTED_INVENTORY_CHANGED');
            $result = ['version' => $data['version'], 'fingerprint' => $fingerprint, 'catalogsInserted' => $inserted,
                'catalogsExpected' => ['areas' => count($catalogs['areas']), 'locations' => count($catalogs['locations']), 'brands' => count($catalogs['brands']), 'models' => count($catalogs['models'])],
                'usersCreated' => $created, 'usersPreserved' => $skipped, 'existingAccountsPreserved' => true, 'inventoryPreserved' => true];
            $this->query("INSERT INTO auditoria_eventos (accion, entidad, entidad_id, despues) VALUES ('LEGACY_IMPORTED', 'migraciones', ?, ?)", [$data['version'], json_encode($result, JSON_THROW_ON_ERROR)]);
            $this->pdo->commit(); return $result + ['alreadyApplied' => false];
        } catch (\Throwable $error) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $error;
        } finally { $this->query('SELECT RELEASE_LOCK(?)', [$lock]); }
    }
}
