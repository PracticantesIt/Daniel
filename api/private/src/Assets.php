<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__ . '/AssetInputs.php';
require_once __DIR__ . '/AssetWorkbook.php';
require_once __DIR__ . '/AssetDepartures.php';
require_once __DIR__ . '/SignedCustody.php';
require_once __DIR__ . '/AssetReturns.php';
require_once __DIR__ . '/MovementEvidence.php';
require_once __DIR__ . '/AssetTrace.php';
require_once __DIR__ . '/Licenses.php';
require_once __DIR__ . '/AssetListing.php';
require_once __DIR__ . '/AssetMovements.php';

interface AssetRepository extends AssetDepartureRepository, SignedCustodyRepository, AssetReturnRepository, AssetTraceRepository, MovementEvidenceRepository, LicenseRepository
{
    public function assetPage(array $query): array;
    public function assetPeople(array $query): array;
    public function assetPending(array $query): array;
    public function assetDashboard(array $query): array;
    public function saveMovementEvidence(UserId $actor, EntityId $id, ?string $previous, string $evidence, string $requestId): array;
    public function assetDetail(string $kind, EntityId $id): array;
    public function saveAsset(UserId $actor, string $kind, ?EntityId $id, array $input, string $requestId): array;
    public function assetMovements(array $query, ?string $kind = null, ?EntityId $id = null): array;
    public function assetMovement(EntityId $id): array;
    public function addAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array;
    public function addAssetLink(UserId $actor, string $kind, EntityId $id, string $targetKind, EntityId $target, string $requestId): array;
    public function removeAssetLink(UserId $actor, string $kind, EntityId $id, EntityId $link, string $requestId): void;
    public function assetReport(): array;
    public function recordWorkbookExport(UserId $actor, string $kind, string $requestId): void;
}

trait ManagesAssets
{
    use ManagesLicenses;
    use ListsAssets;
    use ManagesAssetMovements;

    private function requireAssetSchema(): void
    {
        $ready = (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME IN ('activos_control','activos_apoyos','activos_movimientos')")->fetchColumn();
        if ($ready !== 3) { throw new HttpFailure(503, 'Para activar el ciclo de activos, importa 005_ciclo_activos.sql en phpMyAdmin.'); }
        $columns = (int)$this->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()
            AND ((TABLE_NAME='equipos' AND COLUMN_NAME='etapa_seguimiento')
                OR (TABLE_NAME='activos_control' AND COLUMN_NAME IN
                    ('etapa_seguimiento','fecha_llegada','proveedor','vigencia_desde','vigencia_hasta','referencia_contrato')))")->fetchColumn();
        if ($columns !== 7) { throw new HttpFailure(503, 'Aplica 011_seguimiento_licencias.sql para habilitar el seguimiento de activos y licencias.'); }
    }

    private function requireOperationalSchema(): void
    {
        $ready = (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME IN ('activos_devoluciones','resguardos_firmados')")->fetchColumn();
        if ($ready !== 2) { throw new HttpFailure(503,'Importa 009_control_operativo.sql para activar los controles de inventario.'); }
    }

    private function assetRow(string $kind, EntityId $id, bool $includePending = false, bool $lock = false): array
    {
        $select = $this->assetSelect($kind);
        if ($includePending) {
            $columns = ['activos.*'];
            foreach (array_diff_key($this->assetPendingConditions(),array_flip(['assigned','available','review'])) as $key => $predicate) {
                $columns[] = "($predicate) AS `pending_$key`";
            }
            $select = 'SELECT ' . implode(',', $columns) . ' FROM (' . $select . ') activos';
        }
        $row = $this->query($select . ($lock ? ' FOR UPDATE' : ''), [$id->value])->fetch();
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
        $this->requireOperationalSchema();
        $row = $this->assetRow($kind, $id, true);
        $pending = array_keys(array_filter(array_diff_key($this->assetPendingConditions(),array_flip(['assigned','available','review'])),
            fn(string $key): bool => (bool)$row['pending_' . $key], ARRAY_FILTER_USE_KEY));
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
        $asset = $this->assetRecord($row);
        if ($kind === 'catalogo' && $asset['category'] === 'SOFTWARE' && $this->hasLicenseSchema()
            && $this->query('SELECT 1 FROM licencias WHERE activo_id=?',[$id->value])->fetchColumn()) {
            $license = $this->licenseRecord($this->licenseRow($id));
            $asset = array_replace($asset,['provider'=>$license['provider'],'licenseStart'=>$license['start'],
                'licenseEnd'=>$license['end'],'contractReference'=>$license['reference'],'custodian'=>$license['manager']]);
            $pending = array_values(array_filter($pending,static fn(string $key): bool => $key !== 'licenseReview'));
            if (in_array($license['status'],['POR_VENCER','VENCIDA'],true)) { $pending[] = 'licenseReview'; }
        }
        return ['asset'=>$asset, 'links'=>$links, 'pending'=>$pending];
    }

    public function saveAsset(UserId $actor, string $kind, ?EntityId $id, array $input, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$input,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $before = $id === null ? null : $this->assetRow($kind, $id);
            if ($before !== null && $before['version'] !== $input['version']) {
                throw new HttpFailure(409, 'El activo cambió. Vuelve a abrir su ficha.');
            }
            $values = $input['columns'];
            if ($kind === 'equipo' && !empty($before['compra_fija'])) {
                if ($values['fecha_compra'] !== null && $values['fecha_compra'] !== $before['fecha_compra']) {
                    throw new HttpFailure(409,'La fecha de compra del equipo queda fija después del alta.');
                }
                unset($values['fecha_compra']);
            }
            $profile = $before['perfil'] ?? null;
            if ($kind === 'catalogo' && ($values['categoria'] === 'SOFTWARE' || ($before['categoria'] ?? null) === 'SOFTWARE')
                && $this->hasLicenseSchema()) {
                throw new HttpFailure(409,'Gestiona esta ficha desde Licencias.');
            }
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
                $insertColumns = ['equipo_id','creado_por'];
                $insertValues = ['?','?'];
                if ($kind === 'catalogo') {
                    $insertColumns[] = 'etapa_seguimiento';
                    $insertValues[] = "'NUEVO'";
                }
                array_push($insertColumns,...$columns);
                array_push($insertValues,...array_fill(0,count($columns),'?'));
                $this->query('INSERT INTO activos_control(' . implode(',',$insertColumns) . ') VALUES (' . implode(',',$insertValues) . ')',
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

    /** Deja constancia de quién descargó el inventario completo y cuándo. */
    public function recordWorkbookExport(UserId $actor, string $kind, string $requestId): void
    {
        $this->changeAudit('EXPORTACION_EXCEL','exportaciones',$kind,$actor,null,['type'=>$kind],$requestId);
    }

    public function assetReport(): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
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
        $supportLinks = $this->query("SELECT l.informacion_id, IF(p.equipo_id IS NULL,p.codigo,CONCAT('Id ',p.equipo_id)) AS referencia,
            COALESCE(v.modelo,p.nombre) AS nombre FROM activos_apoyos l JOIN activos_control p ON p.id=l.apoyo_id
            LEFT JOIN v_inventario_actual v ON v.id=p.equipo_id ORDER BY l.informacion_id,l.id LIMIT " . ($limit + 1))->fetchAll();
        if (count($supportLinks) > $limit) { throw new HttpFailure(409, 'El informe completo excede el límite de 10,000 vínculos.'); }
        $supportByAsset = [];
        foreach ($supportLinks as $link) {
            $supportByAsset[$link['informacion_id']][] = $link['referencia'] . ' · ' . $link['nombre'];
        }
        return [
            'support'=>$supportByAsset,
            'trace'=>$this->assetTraceForReport($limit),
            'signed'=>$this->query('SELECT asignacion_id,CAST(MAX(id) AS CHAR) AS id FROM (' . $this->signedAssignments() . ') firmados GROUP BY asignacion_id')
                ->fetchAll(\PDO::FETCH_KEY_PAIR),
            'assets'=>array_map(fn(array $row): array => $this->assetRecord($row), $registrations),
            'assignments'=>array_map(fn(array $row): array => $this->trackingRow($row), $assignments),
            'movements'=>array_map(fn(array $row): array => $this->assetMovementRecord($row), $events),
        ] + $this->licenseReportData($limit);
    }
}

function handleAssets(string $method, string $path, array $query, array $body, AssetRepository $repo, UserId $actor, bool $editor, string $requestId): array
{
    if ($path === '/assets/licenses' || str_starts_with($path,'/assets/licenses/')) {
        return handleLicenses($method,$path,$query,$body,$repo,$actor,$requestId);
    }
    if ($method === 'GET' && $path === '/assets/responsibles') { return [200,$repo->assetPeople($query)]; }
    if (preg_match('#^/assets/responsibles/([1-9][0-9]{0,19})/returns(?:/(print|complete|reset))?$#D',$path,$group)) {
        if (!$editor) { throw new HttpFailure(403,'Las devoluciones requieren permiso de edición.'); }
        queryFields($query,[]);
        return handleReturnGroup($method,$group,$body,$repo,$actor,$requestId);
    }
    if ($method === 'GET' && movementEvidencePath($path)) {
        if (!$editor) { throw new HttpFailure(403,'Los archivos de evidencia requieren permiso de edición.'); }
        queryFields($query,['download']);
        $download = assetChoice(queryText($query,'download',1,'0'),['0','1'],'Formato de evidencia inválido.');
        return [200,$repo->movementEvidence(new EntityId(explode('/',$path)[3]),$download === '1')];
    }
    if (preg_match('#^/assets/assignments/([1-9][0-9]{0,19})/return(?:/(print|complete))?$#D',$path,$return)) {
        if (!$editor) { throw new HttpFailure(403,'Las devoluciones requieren permiso de edición.'); }
        queryFields($query,[]);
        return handleAssetReturns($method,$return,$body,$repo,$actor,$requestId);
    }
    if ($method === 'GET' && ($path === '/assets/signed' || preg_match('#^/assets/(equipo|signed)/([1-9][0-9]{0,19})(/signed|/pdf)$#D',$path,$document))) {
        if (!$editor) { throw new HttpFailure(403, 'Los resguardos firmados requieren permiso de edición.'); }
        if ($path === '/assets/signed') { return [200,$repo->signedCustodyPage($query)]; }
        if ($document[1] === 'equipo' && $document[3] === '/signed') { return [200,$repo->signedCustodyPage($query,new EntityId($document[2]))]; }
        if ($document[1] === 'signed' && $document[3] === '/pdf') {
            queryFields($query,[]);
            return [200,$repo->signedCustodyPdf(new EntityId($document[2]))];
        }
        throw new HttpFailure(404, 'Recurso no encontrado.');
    }
    if (preg_match('#^/assets/custody/([1-9][0-9]{0,19})/confirmations(?:/(revoke))?$#D',$path,$links)) {
        if (!$editor) { throw new HttpFailure(403,'Los enlaces requieren permiso de edición.'); }
        queryFields($query,[]);
        $id = new EntityId($links[1]);
        $revoke = isset($links[2]);
        if ($method === 'GET' && !$revoke) { return [200,$repo->custodyConfirmations($id)]; }
        if ($method === 'POST') {
            exactFields($body,['assignmentId']);
            return [$revoke ? 200 : 201,$repo->issueCustodyLink($actor,$id,EntityId::parse($body['assignmentId']),$revoke,$requestId)];
        }
        throw new HttpFailure(405,'Método no permitido.');
    }
    if ($method === 'GET' && ($path === '/assets/documents' || preg_match('#^/assets/equipo/([1-9][0-9]{0,19})/documents$#D',$path,$library))) {
        if (!$editor) { throw new HttpFailure(403,'Los resguardos requieren permiso de edición.'); }
        return [200,$repo->custodyLibrary($query,isset($library[1]) ? new EntityId($library[1]) : null)];
    }
    if ($path === '/assets/departures' || str_starts_with($path, '/assets/departures/')) {
        return handleAssetDepartures($method,$path,$query,$body,$repo,$actor,$editor,$requestId);
    }
    if ($path === '/assets') {
        if ($method === 'GET') { return [200,$repo->assetPage($query)]; }
        if ($method === 'POST') { return [201,$repo->saveAsset($actor,'catalogo',null,assetProfileInput('catalogo',$body,false),$requestId)]; }
    } elseif ($method === 'GET' && $path === '/assets/trace/options') {
        queryFields($query,['group','q']);
        if ($query === []) { return [200,$repo->assetTraceOptions()]; }
        return [200,$repo->assetTraceOptionSearch(queryText($query,'group',8),queryText($query,'q'))];
    } elseif ($method === 'GET' && $path === '/assets/trace') {
        return [200,$repo->assetTracePage($query)];
    } elseif ($method === 'GET' && $path === '/assets/dashboard') {
        return [200,$repo->assetDashboard($query)];
    } elseif ($method === 'GET' && $path === '/assets/pending') {
        return [200,$repo->assetPending($query)];
    } elseif ($method === 'PATCH' && preg_match('#^/assets/movements/([1-9][0-9]{0,19})/evidence$#D', $path, $parts)) {
        exactFields($body, ['previousEvidence','evidence']);
        $previous = $body['previousEvidence'] === null ? null : dataText($body['previousEvidence'], 500, true);
        return [200,$repo->saveMovementEvidence($actor,new EntityId($parts[1]),$previous,dataText($body['evidence'],500),$requestId)];
    } elseif ($method === 'GET' && preg_match('#^/assets/movements/([1-9][0-9]{0,19})$#D',$path,$parts)) {
        queryFields($query,[]);
        return [200,$repo->assetMovement(new EntityId($parts[1]))];
    } elseif ($method === 'GET' && $path === '/assets/movements') {
        return [200,$repo->assetMovements($query)];
    } elseif ($method === 'GET' && $path === '/assets/report') {
        if (!$editor) { throw new HttpFailure(403, 'La exportación completa requiere permiso de edición.'); }
        queryFields($query, ['type']);
        $kind = queryText($query, 'type', 20, 'equipos');
        if (!in_array($kind, ['equipos','licencias'], true)) { throw new HttpFailure(400, 'Filtros inválidos.'); }
        $workbook = assetWorkbook($repo->assetReport(),$kind);
        $repo->recordWorkbookExport($actor,$kind,$requestId);
        return [200,$workbook];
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
