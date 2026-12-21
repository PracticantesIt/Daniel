<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

// BIGINT UNSIGNED exceeds both JavaScript's safe integer and PHP_INT_MAX.
final class UserId
{
    public function __construct(public readonly string $value)
    {
        if (!preg_match('/^[1-9][0-9]{0,19}$/D', $value) ||
            (strlen($value) === 20 && strcmp($value, '18446744073709551615') > 0)) {
            throw new HttpFailure(400, 'Identificador de usuario inválido.');
        }
    }
}

final class AdminRecord implements \JsonSerializable
{
    public function __construct(public readonly UserId $id, public readonly string $username, public readonly ?string $email,
        public readonly bool $active, public readonly string $createdAt, public readonly ?string $lastLoginAt, public readonly string $version) {}
    public static function fromRow(array $row): self
    {
        return new self(new UserId((string) $row['id']), $row['nombre_usuario'], $row['correo'],
            (bool) $row['activo'], $row['creado_en'], $row['ultimo_acceso_en'], $row['actualizado_en']);
    }
    public function jsonSerialize(): array
    {
        return ['id' => $this->id->value, 'username' => $this->username, 'email' => $this->email,
            'active' => $this->active, 'createdAt' => $this->createdAt, 'lastLoginAt' => $this->lastLoginAt, 'version' => $this->version];
    }
}

final class AdminPage implements \JsonSerializable
{
    /** @param list<AdminRecord> $items */
    public function __construct(public readonly array $items, public readonly int $total, public readonly int $page, public readonly int $pageSize) {}
    public function jsonSerialize(): array { return get_object_vars($this); }
}

final class AdminInput
{
    public function __construct(public readonly string $username, public readonly ?string $email, public readonly bool $active,
        public readonly ?string $password, public readonly ?string $version) {}
    public static function parse(array $body, bool $creating): self
    {
        $expected = $creating ? ['username', 'email', 'active', 'password'] : ['username', 'email', 'active', 'version'];
        if (count($body) !== count($expected) || array_diff($expected, array_keys($body)) !== [] ||
            !is_string($body['username'] ?? null) || !is_bool($body['active'] ?? null) ||
            !(is_string($body['email'] ?? null) || array_key_exists('email', $body) && $body['email'] === null)) {
            throw new HttpFailure(400, 'Revisa los campos del administrador.');
        }
        $username = trim($body['username']);
        if (!preg_match('/^[A-Za-z0-9._-]{1,64}$/D', $username)) {
            throw new HttpFailure(400, 'El usuario admite hasta 64 letras, números, puntos, guiones y guiones bajos.');
        }
        $email = $body['email'] === null ? null : trim($body['email']);
        if ($email === '') { $email = null; }
        if ($email !== null && (strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false)) {
            throw new HttpFailure(400, 'Introduce un correo válido o deja el campo vacío.');
        }
        if ($creating && !validPassword($body['password'])) { throw new HttpFailure(400, 'La contraseña debe tener entre 8 y 128 caracteres.'); }
        if (!$creating && (!is_string($body['version']) || !preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/D', $body['version']))) {
            throw new HttpFailure(400, 'Recarga la lista antes de editar.');
        }
        return new self($username, $email, $body['active'], $creating ? $body['password'] : null, $creating ? null : $body['version']);
    }
}

interface AdminRepository
{
    public function listAdmins(string $search, string $state, int $page): AdminPage;
    public function createAdmin(UserId $actor, AdminInput $input, string $hash, string $requestId): AdminRecord;
    public function updateAdmin(UserId $actor, UserId $target, AdminInput $input, string $requestId): AdminRecord;
}

trait ManagesAdmins
{
    private function adminSelect(): string
    {
        return "SELECT u.id, u.nombre_usuario, u.correo, u.activo, u.creado_en, u.ultimo_acceso_en, u.actualizado_en FROM usuarios u "
            . "WHERE EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = u.id AND r.codigo = 'ADMIN')";
    }
    public function listAdmins(string $search, string $state, int $page): AdminPage
    {
        $filter = ''; $values = [];
        if ($search !== '') {
            $like = '%' . str_replace(['=', '%', '_'], ['==', '=%', '=_'], $search) . '%';
            $filter .= " AND (CONVERT(u.nombre_usuario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR u.correo LIKE ? ESCAPE '=')";
            $values = [$like, $like];
        }
        if ($state !== 'all') { $filter .= ' AND u.activo = ?'; $values[] = $state === 'active' ? 1 : 0; }
        $select = $this->adminSelect() . $filter;
        $total = (int) $this->query('SELECT COUNT(*) FROM (' . $select . ') AS matching_admins', $values)->fetchColumn();
        $pageSize = 20;
        $offset = ($page - 1) * $pageSize;
        $rows = $this->query($select . ' ORDER BY u.nombre_usuario, u.id LIMIT ' . $pageSize . ' OFFSET ' . $offset, $values)->fetchAll();
        return new AdminPage(array_map(AdminRecord::fromRow(...), $rows), $total, $page, $pageSize);
    }
    private function lockAdminActor(UserId $actor): int
    {
        // One mutex for all admin mutations: two admins cannot deactivate each other concurrently.
        $roleId = $this->query("SELECT id FROM roles WHERE codigo = 'ADMIN' FOR UPDATE")->fetchColumn();
        if ($roleId === false) { throw new \RuntimeException('ADMIN_ROLE_MISSING'); }
        $current = $this->query('SELECT activo, (bloqueado_hasta > UTC_TIMESTAMP(6)) AS bloqueado FROM usuarios WHERE id = ? FOR UPDATE', [$actor->value])->fetch();
        if (!$current || !$current['activo'] || $current['bloqueado'] || !in_array('ADMIN', $this->roles($actor->value), true)) {
            throw new HttpFailure(403, 'Se requiere una cuenta administradora activa.');
        }
        return (int) $roleId;
    }
    private function adminRecord(UserId $id, bool $lock = false): AdminRecord
    {
        $row = $this->query($this->adminSelect() . ' AND u.id = ?' . ($lock ? ' FOR UPDATE' : ''), [$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404, 'Administrador no encontrado.'); }
        return AdminRecord::fromRow($row);
    }
    private function adminAudit(string $action, UserId $actor, ?AdminRecord $before, AdminRecord $after, string $requestId): void
    {
        $this->query('INSERT INTO auditoria_eventos (actor_usuario_id, accion, entidad, entidad_id, antes, despues, solicitud_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$actor->value, $action, 'usuarios', $after->id->value,
                $before === null ? null : json_encode($before, JSON_THROW_ON_ERROR), json_encode($after, JSON_THROW_ON_ERROR), $requestId]);
    }
    public function createAdmin(UserId $actor, AdminInput $input, string $hash, string $requestId): AdminRecord
    {
        try {
            return $this->transaction(function () use ($actor, $input, $hash, $requestId): AdminRecord {
                $roleId = $this->lockAdminActor($actor);
                $this->query('INSERT INTO usuarios (nombre_usuario, correo, password_hash, activo) VALUES (?, ?, ?, ?)',
                    [$input->username, $input->email, $hash, (int) $input->active]);
                $id = new UserId($this->connection()->lastInsertId());
                $this->query('INSERT INTO usuario_roles (usuario_id, rol_id) VALUES (?, ?)', [$id->value, $roleId]);
                $created = $this->adminRecord($id);
                $this->adminAudit('ADMIN_CREATED', $actor, null, $created, $requestId);
                return $created;
            });
        } catch (\PDOException $error) {
            if (($error->errorInfo[1] ?? null) === 1062) { throw new HttpFailure(409, 'Ese usuario o correo ya está registrado.'); }
            throw $error;
        }
    }
    public function updateAdmin(UserId $actor, UserId $target, AdminInput $input, string $requestId): AdminRecord
    {
        try {
            return $this->transaction(function () use ($actor, $target, $input, $requestId): AdminRecord {
                $this->lockAdminActor($actor);
                $before = $this->adminRecord($target, true);
                if ($before->version !== $input->version) { throw new HttpFailure(409, 'La cuenta cambió. Recarga la lista antes de guardar.'); }
                if (!$input->active) {
                    if ($actor->value === $target->value) { throw new HttpFailure(409, 'No puedes desactivar tu propia cuenta.'); }
                    $active = (int) $this->query("SELECT COUNT(*) FROM usuarios u WHERE u.activo = 1 AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = u.id AND r.codigo = 'ADMIN')")->fetchColumn();
                    if ($before->active && $active <= 1) { throw new HttpFailure(409, 'Debe quedar al menos un administrador activo.'); }
                }
                $this->query('UPDATE usuarios SET nombre_usuario = ?, correo = ?, activo = ? WHERE id = ?',
                    [$input->username, $input->email, (int) $input->active, $target->value]);
                if (!$input->active) {
                    $this->query('UPDATE sesiones_usuario SET revocada_en = UTC_TIMESTAMP(6) WHERE usuario_id = ? AND revocada_en IS NULL', [$target->value]);
                }
                $after = $this->adminRecord($target);
                $this->adminAudit('ADMIN_UPDATED', $actor, $before, $after, $requestId);
                return $after;
            });
        } catch (\PDOException $error) {
            if (($error->errorInfo[1] ?? null) === 1062) { throw new HttpFailure(409, 'Ese usuario o correo ya está registrado.'); }
            throw $error;
        }
    }
}

function handleAdmins(string $method, string $path, array $query, array $body, AdminRepository $repo, UserId $actor, string $requestId): array
{
    if ($path === '/admins' && $method === 'GET') {
        if (array_diff(array_keys($query), ['q', 'state', 'page']) !== []) { throw new HttpFailure(400, 'Filtros inválidos.'); }
        $search = $query['q'] ?? ''; $state = $query['state'] ?? 'all'; $page = $query['page'] ?? '1';
        if (!is_string($search) || strlen($search) > 128 || !in_array($state, ['all', 'active', 'inactive'], true) ||
            !is_string($page) || !preg_match('/^[1-9][0-9]{0,4}$/D', $page)) { throw new HttpFailure(400, 'Filtros inválidos.'); }
        return [200, $repo->listAdmins(trim($search), $state, (int) $page)];
    }
    if ($path === '/admins' && $method === 'POST') {
        $input = AdminInput::parse($body, true);
        return [201, $repo->createAdmin($actor, $input, createPassword($input->password), $requestId)];
    }
    if ($method === 'PATCH' && preg_match('#^/admins/([^/]+)$#D', $path, $match)) {
        return [200, $repo->updateAdmin($actor, new UserId($match[1]), AdminInput::parse($body, false), $requestId)];
    }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}
