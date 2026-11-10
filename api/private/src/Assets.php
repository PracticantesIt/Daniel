<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/AssetInputs.php';
require_once __DIR__ . '/AssetWorkbook.php';

interface AssetRepository
{
    public function assetPage(array $query): array;
    public function assetDetail(string $kind, EntityId $id): array;
    public function saveAsset(UserId $actor, string $kind, ?EntityId $id, array $input, string $requestId): array;
    public function assetMovements(array $query, ?string $kind = null, ?EntityId $id = null): array;
    public function addAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array;
    public function addAssetLink(UserId $actor, string $kind, EntityId $id, string $targetKind, EntityId $target, string $requestId): array;
    public function removeAssetLink(UserId $actor, string $kind, EntityId $id, EntityId $link, string $requestId): void;
    public function assetReport(): array;
}

trait ManagesAssets
{
    private function requireAssetSchema(): void
    {
        $ready = (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME IN ('activos_control','activos_apoyos','activos_movimientos')")->fetchColumn();
        if ($ready !== 3) { throw new HttpFailure(503, 'Para activar el ciclo de activos, importa 005_ciclo_activos.sql en phpMyAdmin.'); }
    }

    private function assetSelect(?string $kind = null): string
    {
        $verification = "(SELECT MAX(v.fecha) FROM activos_movimientos v
            WHERE v.activo_id=c.id AND v.tipo='VERIFICACION' AND v.resultado='PRESENTE')";
        $equipment = "SELECT 'equipo' AS origen,i.id AS referencia,c.id AS perfil,i.codigo_inventario AS codigo,i.modelo AS nombre,
                    COALESCE(c.categoria,'HARDWARE') AS categoria,i.tipo,i.marca,i.numero_serie,i.estado_operativo AS estado,
                    i.asignacion_id,i.responsable AS custodio,i.area AS departamento,i.ubicacion,
                    c.propietario,c.fecha_compra,c.clasificacion,c.confidencialidad,c.integridad,c.disponibilidad,c.descripcion,
                    COALESCE(c.actualizado_en,i.actualizado_en) AS version,$verification AS verificado
                FROM v_inventario_actual i LEFT JOIN activos_control c ON c.equipo_id=i.id";
        $catalog = "SELECT 'catalogo' AS origen,c.id AS referencia,c.id AS perfil,c.codigo,c.nombre,c.categoria,
                    NULL AS tipo,NULL AS marca,NULL AS numero_serie,c.estado,NULL AS asignacion_id,c.custodio,
                    c.departamento,c.ubicacion,c.propietario,c.fecha_compra,c.clasificacion,c.confidencialidad,c.integridad,
                    c.disponibilidad,c.descripcion,c.actualizado_en AS version,$verification AS verificado
                FROM activos_control c WHERE c.equipo_id IS NULL";
        return match ($kind) {
            'equipo' => $equipment . ' WHERE i.id=?',
            'catalogo' => $catalog . ' AND c.id=?',
            null => $equipment . ' UNION ALL ' . $catalog,
        };
    }

    private function assetRecord(array $row): array
    {
        return [
            'kind'=>$row['origen'], 'id'=>(string)$row['referencia'], 'code'=>$row['codigo'], 'name'=>$row['nombre'],
            'category'=>$row['categoria'], 'type'=>$row['tipo'], 'brand'=>$row['marca'], 'serial'=>$row['numero_serie'],
            'status'=>$row['estado'], 'assignmentId'=>$row['asignacion_id'] === null ? null : (string)$row['asignacion_id'],
            'custodian'=>$row['custodio'], 'department'=>$row['departamento'], 'location'=>$row['ubicacion'],
            'owner'=>$row['propietario'], 'purchaseDate'=>$row['fecha_compra'], 'classification'=>$row['clasificacion'],
            'confidentiality'=>$row['confidencialidad'], 'integrity'=>$row['integridad'], 'availability'=>$row['disponibilidad'],
            'notes'=>$row['descripcion'], 'version'=>$row['version'], 'lastVerified'=>$row['verificado'],
        ];
    }

    public function assetPage(array $query): array
    {
        $this->requireAssetSchema();
        queryFields($query, ['q','category','verification','page']);
        $search = queryText($query, 'q');
        $category = queryText($query, 'category', 24, 'all');
        $verification = assetChoice(queryText($query, 'verification', 12, 'all'), ['all','due'], 'Filtro de verificación inválido.');
        $select = 'SELECT * FROM (' . $this->assetSelect() . ') activos WHERE 1=1';
        $parameters = [];
        if ($category !== 'all') {
            $select .= ' AND categoria=?';
            $parameters[] = assetChoice($category, ASSET_CATEGORIES, 'Categoría de activo inválida.');
        }
        if ($verification === 'due') {
            $select .= " AND estado<>'BAJA' AND (verificado IS NULL OR DATE_ADD(verificado, INTERVAL 1 YEAR)<=UTC_DATE()
                OR (SELECT v.resultado FROM activos_movimientos v WHERE v.activo_id=activos.perfil AND v.tipo='VERIFICACION'
                    ORDER BY v.fecha DESC,v.id DESC LIMIT 1)<>'PRESENTE')";
        }
        if ($search !== '') {
            $select .= " AND (codigo LIKE ? ESCAPE '=' OR nombre LIKE ? ESCAPE '=' OR propietario LIKE ? ESCAPE '='
                OR custodio LIKE ? ESCAPE '=' OR numero_serie LIKE ? ESCAPE '=' OR CAST(referencia AS CHAR)=?
                OR (origen='equipo' AND EXISTS (SELECT 1 FROM equipo_imeis mi WHERE mi.equipo_id=referencia AND mi.imei LIKE ? ESCAPE '=')))";
            $term = searchLike($search);
            $parameters = array_merge($parameters, [$term,$term,$term,$term,$term,$search,$term]);
        }
        return $this->registryPage($select, $parameters, ' ORDER BY origen,referencia DESC', queryPage($query),
            fn(array $row): array => $this->assetRecord($row));
    }

    private function assetRow(string $kind, EntityId $id): array
    {
        $row = $this->query($this->assetSelect($kind), [$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404, 'Activo no encontrado.'); }
        return $row;
    }

    private function assetProfile(array $row, UserId $actor): string
    {
        if ($row['perfil'] !== null) { return (string)$row['perfil']; }
        $this->query("INSERT INTO activos_control(equipo_id,categoria,creado_por) VALUES (?,'HARDWARE',?)",
            [(string)$row['referencia'], $actor->value]);
        return (string)$this->connection()->lastInsertId();
    }

    public function assetDetail(string $kind, EntityId $id): array
    {
        $this->requireAssetSchema();
        $row = $this->assetRow($kind, $id);
        $links = [];
        if ($row['perfil'] !== null) {
            $profile = (string)$row['perfil'];
            $related = $this->query("SELECT l.id,IF(l.informacion_id=?,'apoyo','informacion') AS relacion,
                    c.id AS perfil,c.equipo_id,COALESCE(i.codigo_inventario,c.codigo) AS codigo,
                    COALESCE(i.modelo,c.nombre) AS nombre,c.categoria
                FROM activos_apoyos l
                JOIN activos_control c ON c.id=IF(l.informacion_id=?,l.apoyo_id,l.informacion_id)
                LEFT JOIN v_inventario_actual i ON i.id=c.equipo_id
                WHERE l.informacion_id=? OR l.apoyo_id=? ORDER BY c.categoria,nombre LIMIT 200",
                [$profile,$profile,$profile,$profile])->fetchAll();
            foreach ($related as $link) {
                $links[] = ['id'=>(string)$link['id'], 'direction'=>$link['relacion'],
                    'kind'=>$link['equipo_id'] === null ? 'catalogo' : 'equipo',
                    'assetId'=>(string)($link['equipo_id'] ?? $link['perfil']),
                    'code'=>$link['codigo'], 'name'=>$link['nombre'], 'category'=>$link['categoria']];
            }
        }
        return ['asset'=>$this->assetRecord($row), 'links'=>$links];
    }

    public function saveAsset(UserId $actor, string $kind, ?EntityId $id, array $input, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$input,$requestId): array {
            $this->lockEditor($actor);
            $this->lockInventory();
            $before = $id === null ? null : $this->assetRow($kind, $id);
            if ($before !== null && $before['version'] !== $input['version']) {
                throw new HttpFailure(409, 'El activo cambió. Vuelve a abrir su ficha.');
            }
            $values = $input['columns'];
            $profile = $before['perfil'] ?? null;
            if ($profile !== null && ($before['categoria'] === 'INFORMACION') !== ($values['categoria'] === 'INFORMACION')) {
                if ($this->query('SELECT 1 FROM activos_apoyos WHERE informacion_id=? OR apoyo_id=? LIMIT 1', [$profile,$profile])->fetchColumn()) {
                    throw new HttpFailure(409, 'Retira los vínculos antes de cambiar entre información y apoyo.');
                }
            }
            if ($kind === 'catalogo') {
                $code = $values['codigo'];
                $duplicate = $this->query('SELECT 1 FROM equipos WHERE codigo_inventario=? UNION ALL
                    SELECT 1 FROM activos_control WHERE codigo=? AND id<>? LIMIT 1',
                    [$code,$code,$profile ?? '0'])->fetchColumn();
                if ($duplicate) { throw new HttpFailure(409, 'Este código ya identifica otro activo.'); }
            }
            $columns = array_keys($values);
            if ($profile === null) {
                $this->query('INSERT INTO activos_control(equipo_id,creado_por,' . implode(',', $columns) . ') VALUES (' .
                    implode(',', array_fill(0, count($columns) + 2, '?')) . ')',
                    array_merge([$kind === 'equipo' ? $id?->value : null,$actor->value], array_values($values)));
                $profile = (string)$this->connection()->lastInsertId();
            } else {
                $set = implode(',', array_map(static fn(string $field): string => $field . '=?', $columns));
                $this->query('UPDATE activos_control SET ' . $set .
                    ',actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',
                    array_merge(array_values($values), [(string)$profile]));
            }
            $reference = $id ?? new EntityId((string)$profile);
            $record = $this->assetRecord($this->assetRow($kind, $reference));
            $this->changeAudit($before === null ? 'ACTIVO_CREADO' : 'ACTIVO_ACTUALIZADO', 'activos_control', (string)$profile, $actor,
                $before === null ? null : $this->assetRecord($before), $record, $requestId, $kind === 'equipo' ? $reference->value : null);
            return $record;
        });
    }

    private function movementSelect(): string
    {
        return "SELECT m.*,c.equipo_id,c.id AS perfil,COALESCE(i.codigo_inventario,c.codigo) AS codigo,
                    COALESCE(i.modelo,c.nombre) AS nombre,u.nombre_usuario AS actor
                FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                LEFT JOIN v_inventario_actual i ON i.id=c.equipo_id JOIN usuarios u ON u.id=m.actor_id";
    }

    private function assetMovementRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'], 'kind'=>$row['equipo_id'] === null ? 'catalogo' : 'equipo',
            'assetId'=>(string)($row['equipo_id'] ?? $row['perfil']),
            'code'=>$row['codigo'], 'name'=>$row['nombre'], 'type'=>$row['tipo'], 'date'=>$row['fecha'],
            'outcome'=>$row['resultado'], 'custodian'=>$row['custodio'], 'detail'=>$row['detalle'],
            'evidence'=>$row['evidencia'], 'vendor'=>$row['proveedor'], 'approvedBy'=>$row['autorizado_por'],
            'controls'=>$row['controles'] === null ? null : json_decode($row['controles'], true, 8, JSON_THROW_ON_ERROR),
            'assignmentId'=>$row['asignacion_id'] === null ? null : (string)$row['asignacion_id'],
            'actor'=>$row['actor'], 'createdAt'=>$row['creado_en'],
        ];
    }

    public function assetMovements(array $query, ?string $kind = null, ?EntityId $id = null): array
    {
        $this->requireAssetSchema();
        queryFields($query, ['type','q','page']);
        $type = queryText($query, 'type', 16, 'all');
        $search = queryText($query, 'q');
        $select = $this->movementSelect() . ' WHERE 1=1';
        $parameters = [];
        if ($type !== 'all') {
            $select .= ' AND m.tipo=?';
            $parameters[] = assetChoice($type, array_keys(ASSET_OUTCOMES), 'Tipo de movimiento inválido.');
        }
        if ($id !== null) {
            $row = $this->assetRow($kind ?? 'equipo', $id);
            $select .= ' AND m.activo_id=?';
            $parameters[] = $row['perfil'] ?? '0';
        }
        if ($search !== '') {
            $select .= " AND (COALESCE(i.codigo_inventario,c.codigo) LIKE ? ESCAPE '=' OR COALESCE(i.modelo,c.nombre) LIKE ? ESCAPE '='
                OR m.custodio LIKE ? ESCAPE '=' OR m.evidencia LIKE ? ESCAPE '=')";
            array_push($parameters, ...array_fill(0, 4, searchLike($search)));
        }
        return $this->registryPage($select, $parameters, ' ORDER BY m.fecha DESC,m.id DESC', queryPage($query),
            fn(array $row): array => $this->assetMovementRecord($row));
    }

    public function addAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$input,$requestId): array {
            $this->lockEditor($actor);
            $this->lockInventory();
            $row = $this->assetRow($kind, $id);
            $assignmentId = null;
            if ($input['type'] === 'RECEPCION' && $row['custodio'] === null) {
                throw new HttpFailure(409, 'Asigna un custodio antes de registrar la recepción firmada.');
            }
            if (in_array($input['type'], ['RECEPCION','DEVOLUCION'], true)) {
                $assignmentId = $row['asignacion_id'] === null ? null : (string)$row['asignacion_id'];
                if ($kind === 'equipo' && ($assignmentId === null || $input['assignmentId'] !== $assignmentId)) {
                    throw new HttpFailure(409, 'La asignación vigente cambió. Vuelve a abrir la ficha del equipo.');
                }
                if ($kind === 'catalogo' && ($row['custodio'] === null || $input['version'] !== $row['version'])) {
                    throw new HttpFailure(409, 'Revisa el custodio actual antes de registrar este movimiento.');
                }
            }
            if ($input['type'] === 'DISPOSICION' && $row['estado'] !== 'BAJA') {
                throw new HttpFailure(409, 'Da de baja el activo antes de registrar su disposición.');
            }
            $profile = $this->assetProfile($row, $actor);
            $this->query('INSERT INTO activos_movimientos(activo_id,asignacion_id,tipo,fecha,resultado,custodio,detalle,evidencia,
                proveedor,autorizado_por,controles,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                [$profile,$assignmentId,$input['type'],$input['date'],$input['outcome'],$row['custodio'],$input['detail'],
                 $input['evidence'],$input['vendor'],$input['approvedBy'],
                 $input['controls'] === null ? null : json_encode($input['controls'], JSON_THROW_ON_ERROR),$actor->value]);
            $movement = (string)$this->connection()->lastInsertId();
            if ($input['type'] === 'DEVOLUCION' && $input['outcome'] === 'RECIBIDO') {
                if ($kind === 'equipo') {
                    $this->updateDestination($id->value, null, $actor, $requestId);
                    $this->query('UPDATE equipos SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$id->value]);
                } else {
                    $this->query('UPDATE activos_control SET custodio=NULL,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$profile]);
                }
            }
            $saved = $this->assetMovementRecord($this->query($this->movementSelect() . ' WHERE m.id=?', [$movement])->fetch());
            $this->changeAudit('ACTIVO_MOVIMIENTO_REGISTRADO', 'activos_movimientos', $movement, $actor, null, $saved,
                $requestId, $kind === 'equipo' ? $id->value : null);
            return $saved;
        });
    }

    public function addAssetLink(UserId $actor, string $kind, EntityId $id, string $targetKind, EntityId $target, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$targetKind,$target,$requestId): array {
            $this->lockEditor($actor);
            $this->lockInventory();
            $source = $this->assetRow($kind, $id);
            $destination = $this->assetRow($targetKind, $target);
            if ($source['categoria'] !== 'INFORMACION' || $destination['categoria'] === 'INFORMACION') {
                throw new HttpFailure(400, 'Vincula un activo de información con un activo de apoyo.');
            }
            $sourceProfile = $this->assetProfile($source, $actor);
            $targetProfile = $this->assetProfile($destination, $actor);
            if ($this->query('SELECT 1 FROM activos_apoyos WHERE informacion_id=? AND apoyo_id=?', [$sourceProfile,$targetProfile])->fetchColumn()) {
                throw new HttpFailure(409, 'El vínculo ya está registrado.');
            }
            $this->query('INSERT INTO activos_apoyos(informacion_id,apoyo_id,creado_por) VALUES (?,?,?)',
                [$sourceProfile,$targetProfile,$actor->value]);
            $link = (string)$this->connection()->lastInsertId();
            $record = ['id'=>$link,'kind'=>$targetKind,'assetId'=>$target->value,'code'=>$destination['codigo']];
            $this->changeAudit('ACTIVO_APOYO_VINCULADO', 'activos_apoyos', $link, $actor, null, $record, $requestId,
                $targetKind === 'equipo' ? $target->value : null);
            return $record;
        });
    }

    public function removeAssetLink(UserId $actor, string $kind, EntityId $id, EntityId $link, string $requestId): void
    {
        $this->requireAssetSchema();
        $this->transaction(function () use ($actor,$kind,$id,$link,$requestId): void {
            $this->lockEditor($actor);
            $this->lockInventory();
            $source = $this->assetRow($kind, $id);
            $before = $this->query('SELECT id,apoyo_id FROM activos_apoyos WHERE id=? AND informacion_id=? FOR UPDATE',
                [$link->value,$source['perfil']])->fetch();
            if (!$before) { throw new HttpFailure(404, 'Vínculo no encontrado.'); }
            $this->query('DELETE FROM activos_apoyos WHERE id=?', [$link->value]);
            $this->changeAudit('ACTIVO_APOYO_RETIRADO', 'activos_apoyos', $link->value, $actor,
                ['supportProfile'=>(string)$before['apoyo_id']], null, $requestId);
        });
    }

    public function assetReport(): array
    {
        $this->requireAssetSchema();
        return $this->transaction(fn(): array => $this->readAssetReport());
    }

    private function readAssetReport(): array
    {
        $limit = 10000;
        $registrations = $this->query('SELECT * FROM (' . $this->assetSelect() . ') activos ORDER BY origen,referencia LIMIT ' . ($limit + 1))->fetchAll();
        $assignments = $this->query($this->assignmentSelect() . ' ORDER BY desde DESC,movimiento_id DESC LIMIT ' . ($limit + 1))->fetchAll();
        $events = $this->query($this->movementSelect() .
            " WHERE m.tipo IN ('RECEPCION','DEVOLUCION','DISPOSICION','VERIFICACION') ORDER BY m.fecha DESC,m.id DESC LIMIT " . ($limit + 1))->fetchAll();
        if (count($registrations) > $limit || count($assignments) > $limit || count($events) > $limit) {
            throw new HttpFailure(409, 'El informe completo excede el límite de 10,000 registros por conjunto.');
        }
        return [
            'assets'=>array_map(fn(array $row): array => $this->assetRecord($row), $registrations),
            'assignments'=>array_map(fn(array $row): array => $this->trackingRow($row), $assignments),
            'movements'=>array_map(fn(array $row): array => $this->assetMovementRecord($row), $events),
        ];
    }
}

function handleAssets(string $method, string $path, array $query, array $body, AssetRepository $repo, UserId $actor, bool $editor, string $requestId): array
{
    if ($path === '/assets') {
        if ($method === 'GET') { return [200,$repo->assetPage($query)]; }
        if ($method === 'POST') { return [201,$repo->saveAsset($actor,'catalogo',null,assetProfileInput('catalogo',$body,false),$requestId)]; }
    } elseif ($method === 'GET' && $path === '/assets/movements') {
        return [200,$repo->assetMovements($query)];
    } elseif ($method === 'GET' && $path === '/assets/report') {
        if (!$editor) { throw new HttpFailure(403, 'La exportación completa requiere permiso de edición.'); }
        queryFields($query, []);
        return [200,assetWorkbook($repo->assetReport())];
    } elseif (preg_match('#^/assets/(equipo|catalogo)/([1-9][0-9]{0,19})(?:/(movements|links)(?:/([1-9][0-9]{0,19})/remove)?)?$#D', $path, $parts)) {
        $kind = $parts[1];
        $id = new EntityId($parts[2]);
        $section = $parts[3] ?? '';
        if ($section === '') {
            if ($method === 'GET') { queryFields($query, []); return [200,$repo->assetDetail($kind,$id)]; }
            if ($method === 'PATCH') { return [200,$repo->saveAsset($actor,$kind,$id,assetProfileInput($kind,$body,true),$requestId)]; }
        } elseif ($section === 'movements' && !isset($parts[4])) {
            if ($method === 'GET') { return [200,$repo->assetMovements($query,$kind,$id)]; }
            if ($method === 'POST') { return [201,$repo->addAssetMovement($actor,$kind,$id,assetMovementInput($body),$requestId)]; }
        } elseif ($section === 'links' && $method === 'POST') {
            if (isset($parts[4])) {
                exactFields($body, []);
                $repo->removeAssetLink($actor,$kind,$id,new EntityId($parts[4]),$requestId);
                return [204,null];
            }
            exactFields($body, ['kind','id']);
            return [201,$repo->addAssetLink($actor,$kind,$id,assetKind($body['kind']),EntityId::parse($body['id']),$requestId)];
        }
    }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}
