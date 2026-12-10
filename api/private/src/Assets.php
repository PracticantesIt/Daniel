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
}

trait ManagesAssets
{
    use ManagesLicenses;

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

    private function assetSelect(?string $kind = null): string
    {
        $purchase = $this->hasEquipmentPurchaseSchema() ? 'e.fecha_compra' : 'NULL';
        $verification = "(SELECT MAX(v.fecha) FROM activos_movimientos v
            WHERE v.activo_id=c.id AND v.tipo='VERIFICACION' AND v.resultado='PRESENTE' AND v.fecha<=UTC_DATE())";
        $equipment = "SELECT 'equipo' AS origen,i.id AS referencia,c.id AS perfil,i.codigo_inventario AS codigo,i.modelo AS nombre,
                    COALESCE(c.categoria,'HARDWARE') AS categoria,i.tipo,i.marca,i.numero_serie,i.estado_operativo AS estado,
                    (SELECT GROUP_CONCAT(imei ORDER BY ranura SEPARATOR ', ') FROM equipo_imeis WHERE equipo_id=i.id) AS imeis,
                    i.asignacion_id,i.responsable_id,i.area_id,i.responsable AS custodio,i.area AS departamento,i.ubicacion,
                    c.propietario,COALESCE($purchase,c.fecha_compra) AS fecha_compra,($purchase IS NOT NULL) AS compra_fija,
                    c.fecha_llegada,c.proveedor,c.vigencia_desde,c.vigencia_hasta,c.referencia_contrato,
                    c.clasificacion,c.confidencialidad,c.integridad,c.disponibilidad,c.descripcion,
                    COALESCE(c.actualizado_en,i.actualizado_en) AS version,$verification AS verificado,
                    e.etapa_seguimiento AS periodo,e.creado_en AS registrado_en,
                    (SELECT JSON_ARRAYAGG(JSON_OBJECT('assignmentId',CAST(ax.id AS CHAR),'id',CAST(rx.id AS CHAR),'name',rx.nombre) ORDER BY ax.id)
                        FROM asignaciones ax JOIN responsables rx ON rx.id=ax.responsable_id WHERE ax.equipo_id=i.id AND ax.vigente=1) AS responsables
                FROM v_inventario_actual i JOIN equipos e ON e.id=i.id LEFT JOIN activos_control c ON c.equipo_id=i.id";
        $catalog = "SELECT 'catalogo' AS origen,c.id AS referencia,c.id AS perfil,c.codigo,c.nombre,c.categoria,
                    NULL AS tipo,NULL AS marca,NULL AS numero_serie,c.estado,NULL AS imeis,NULL AS asignacion_id,NULL AS responsable_id,NULL AS area_id,c.custodio,
                    c.departamento,c.ubicacion,c.propietario,c.fecha_compra,0 AS compra_fija,c.fecha_llegada,c.proveedor,c.vigencia_desde,c.vigencia_hasta,
                    c.referencia_contrato,c.clasificacion,c.confidencialidad,c.integridad,c.disponibilidad,c.descripcion,
                    c.actualizado_en AS version,$verification AS verificado,c.etapa_seguimiento AS periodo,c.creado_en AS registrado_en,
                    NULL AS responsables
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
            'imeis'=>$row['imeis'], 'status'=>$row['estado'], 'assignmentId'=>$row['asignacion_id'] === null ? null : (string)$row['asignacion_id'],
            'custodian'=>$row['custodio'], 'department'=>$row['departamento'], 'location'=>$row['ubicacion'],
            'responsibles'=>json_decode($row['responsables'] ?? '[]',true,8,JSON_THROW_ON_ERROR),
            'owner'=>$row['propietario'], 'purchaseDate'=>$row['fecha_compra'], 'purchaseLocked'=>(bool)$row['compra_fija'],
            'classification'=>$row['clasificacion'],
            'arrivalDate'=>$row['fecha_llegada'], 'provider'=>$row['proveedor'],
            'licenseStart'=>$row['vigencia_desde'], 'licenseEnd'=>$row['vigencia_hasta'],
            'contractReference'=>$row['referencia_contrato'], 'registeredAt'=>$row['registrado_en'],
            'followup'=>$row['periodo'] === 'NUEVO' ? 'nuevo' : 'anterior',
            'confidentiality'=>$row['confidencialidad'], 'integrity'=>$row['integridad'], 'availability'=>$row['disponibilidad'],
            'notes'=>$row['descripcion'], 'version'=>$row['version'], 'lastVerified'=>$row['verificado'],
        ];
    }

    public function assetPage(array $query): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query, ['q','category','verification','pending','scope','type','areaId','responsibleId','period','page']);
        [$select,$parameters] = $this->assetListSelect($query);
        return $this->registryPage($select, $parameters, ' ORDER BY origen,referencia DESC', queryPage($query),
            fn(array $row): array => $this->assetRecord($row));
    }

    public function assetPeople(array $query): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query,['q','period','page','type','areaId','responsibleId','pending']);
        $search = queryText($query,'q');
        $person = queryText($query,'responsibleId',20,'all');
        [$assets,$values] = $this->assetListSelect(array_replace($query,['scope'=>'equipment','q'=>'','responsibleId'=>'all']));
        $select = "SELECT r.id,r.nombre FROM responsables r WHERE (EXISTS (
            SELECT 1 FROM asignaciones a JOIN ($assets) activos ON activos.referencia=a.equipo_id
            WHERE a.responsable_id=r.id AND a.vigente=1 AND NOT ".$this->retiredAssetCondition();
        if ($search !== '') {
            $personMatch = $this->responsibleMatches('r');
            $select .= " AND ($personMatch OR activos.nombre LIKE ? ESCAPE '='
                OR CONVERT(activos.numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR CONVERT(activos.imeis USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')";
            array_push($values,...array_fill(0,5,searchLike($search)));
        }
        $select .= ')';
        $showLicenses = $this->hasLicenseSchema();
        if ($showLicenses && ($query['type'] ?? 'all') === 'all' && ($query['pending'] ?? 'all') === 'all') {
            $select .= " OR EXISTS (SELECT 1 FROM licencia_asignaciones s JOIN licencias l ON l.activo_id=s.licencia_id
                JOIN activos_control c ON c.id=l.activo_id WHERE s.responsable_id=r.id AND s.vigente=1";
            $period = $query['period'] ?? 'all';
            if ($period !== 'all') {
                $select .= ' AND ('.$this->assetPeriodCondition($period,'c.etapa_seguimiento').')';
                if ($period === 'actual') { $select .= " AND c.etapa_seguimiento='NUEVO' AND c.creado_en>=?"; $values[] = ASSET_TRACKING_STARTED_UTC; }
            }
            $area = $query['areaId'] ?? 'all';
            if ($area === 'none') { $select .= ' AND l.area_id IS NULL'; }
            elseif ($area !== 'all') { $select .= ' AND l.area_id=?'; $values[] = EntityId::parse($area)->value; }
            if ($search !== '') {
                $select .= " AND ($personMatch OR c.nombre LIKE ? ESCAPE '='
                    OR CONVERT(c.codigo USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')";
                array_push($values,...array_fill(0,4,searchLike($search)));
            }
            $select .= ')';
        }
        $select .= ')';
        if ($person !== 'all') { $select .= ' AND r.id=?'; $values[] = EntityId::parse($person)->value; }
        $page = $this->registryPage($select,$values,' ORDER BY nombre,id',queryPage($query),
            static fn(array $row): array => ['id'=>(string)$row['id'],'name'=>$row['nombre'],'equipment'=>[],'licenses'=>[]]);
        if (!$page['items']) { return $page; }
        $people = array_column($page['items'],null,'id');
        $ids = array_column($page['items'],'id');
        $placeholders = implode(',',array_fill(0,count($ids),'?'));
        $rows = $this->query("SELECT a.responsable_id,a.id AS asignacion,v.id,v.modelo,v.tipo,v.numero_serie,v.estado_operativo,ar.nombre AS area,
                (SELECT GROUP_CONCAT(imei ORDER BY ranura SEPARATOR ', ') FROM equipo_imeis WHERE equipo_id=v.id) AS imeis
            FROM asignaciones a JOIN v_inventario_actual v ON v.id=a.equipo_id JOIN areas ar ON ar.id=a.area_id
            WHERE a.vigente=1 AND a.responsable_id IN ($placeholders)
                AND v.estado_operativo NOT IN ('BAJA','LEGADO_3') AND NOT (v.tipo='OTRO' AND v.estado_operativo='LEGADO_0')
            ORDER BY v.modelo,v.id",$ids)->fetchAll();
        foreach ($rows as $row) {
            $people[$row['responsable_id']]['equipment'][] = [
                'id'=>(string)$row['id'],'assignmentId'=>(string)$row['asignacion'],'model'=>$row['modelo'],
                'type'=>$row['tipo'],'identifier'=>$row['tipo']==='TELEFONO' ? $row['imeis'] : $row['numero_serie'],
                'area'=>$row['area'],
            ];
        }
        if ($showLicenses) {
            $rows = $this->query("SELECT s.responsable_id,c.id,c.nombre FROM licencia_asignaciones s
                JOIN activos_control c ON c.id=s.licencia_id
                WHERE s.vigente=1 AND s.responsable_id IN ($placeholders) ORDER BY c.nombre,c.id",$ids)->fetchAll();
            foreach ($rows as $row) { $people[$row['responsable_id']]['licenses'][] = ['id'=>(string)$row['id'],'name'=>$row['nombre']]; }
        }
        $page['items'] = array_values($people);
        return $page;
    }

    private function assetListSelect(array $query): array
    {
        $select = 'SELECT * FROM (' . $this->assetSelect() . ') activos WHERE 1=1';
        $parameters = [];
        $period = assetChoice(queryText($query,'period',10,'all'),['all','actual','nuevo','anterior'],'Etapa de seguimiento inválida.');
        $current = $period === 'actual';
        if (!$current) { $select .= ' AND (' . $this->assetPeriodCondition($period) . ')'; }
        $scope = assetChoice(queryText($query,'scope',10,'all'),['all','equipment','registry','catalog','licenses'],'Origen de activo inválido.');
        if ($scope === 'equipment') {
            $select .= " AND origen='equipo'";
        } elseif ($scope === 'registry') {
            $select .= " AND (origen='equipo' OR categoria<>'SOFTWARE')";
        } elseif ($scope === 'catalog') {
            $select .= " AND origen='catalogo' AND categoria<>'SOFTWARE'";
        } elseif ($scope === 'licenses') {
            $select .= " AND origen='catalogo' AND categoria='SOFTWARE'";
        }
        $category = queryText($query,'category',24,'all');
        if ($category !== 'all') {
            $select .= ' AND categoria=?';
            $parameters[] = assetChoice($category,ASSET_CATEGORIES,'Categoría de activo inválida.');
        }
        $type = queryText($query,'type',20,'all');
        if ($type !== 'all') {
            if (EquipmentType::tryFrom($type) === null) { throw new HttpFailure(400,'Tipo de equipo inválido.'); }
            $select .= ' AND tipo=?';
            $parameters[] = $type;
        }
        foreach (['areaId'=>'area_id','responsibleId'=>'responsable_id'] as $key=>$column) {
            $value = queryText($query,$key,20,'all');
            if ($value === 'none') {
                $select .= ' AND ' . $column . ' IS NULL';
            } elseif ($value !== 'all') {
                $filterId = EntityId::parse($value)->value;
                if ($key === 'responsibleId') {
                    $select .= " AND (responsable_id=? OR (origen='equipo' AND EXISTS (
                        SELECT 1 FROM asignaciones persona WHERE persona.equipo_id=activos.referencia AND persona.vigente=1 AND persona.responsable_id=?)))";
                    array_push($parameters,$filterId,$filterId);
                } else {
                    $select .= ' AND ' . $column . '=?';
                    $parameters[] = $filterId;
                }
            }
        }
        $conditions = $this->assetPendingConditions($current);
        $pending = assetChoice(queryText($query,'pending',24,'all'),['all',...array_keys($conditions)],'Filtro de pendiente inválido.');
        if ($current && $pending === 'all') { $select .= ' AND (' . $this->currentAssetCondition() . ')'; }
        $verification = assetChoice(queryText($query,'verification',12,'all'),['all','due'],'Filtro de verificación inválido.');
        if ($verification === 'due') { $select .= ' AND (' . $conditions['verification'] . ')'; }
        if ($pending !== 'all') { $select .= ' AND (' . $conditions[$pending] . ')'; }
        $search = queryText($query,'q');
        if ($search !== '') {
            $personMatch = $this->responsibleMatches('r');
            $select .= " AND (CONVERT(codigo USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR nombre LIKE ? ESCAPE '=' OR propietario LIKE ? ESCAPE '='
                OR custodio LIKE ? ESCAPE '=' OR CONVERT(numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR CAST(referencia AS CHAR)=?
                OR CONVERT(imeis USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR (origen='equipo' AND EXISTS (SELECT 1 FROM asignaciones persona JOIN responsables r ON r.id=persona.responsable_id
                    WHERE persona.equipo_id=activos.referencia AND persona.vigente=1 AND $personMatch)))";
            $term = searchLike($search);
            array_push($parameters,$term,$term,$term,$term,$term,$search,$term,$term,$term);
        }
        return [$select,$parameters];
    }

    private function assetPeriodCondition(string $period, string $column = 'activos.periodo'): string
    {
        return match ($period) {
            'nuevo' => $column . "='NUEVO'",
            'anterior' => $column . "='ANTERIOR'",
            default => '1=1',
        };
    }

    private function currentAssetCondition(): string
    {
        return "activos.periodo='NUEVO' AND activos.registrado_en >= '" . ASSET_TRACKING_STARTED_UTC . "'";
    }

    public function assetDashboard(array $query): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query,['type','areaId','responsibleId','period']);
        [$select,$values] = $this->assetListSelect($query+['scope'=>'equipment']);
        $conditions = $this->assetPendingConditions(($query['period'] ?? 'all') === 'actual');
        $counts = ['COUNT(*) AS total'];
        foreach (['assigned','available','review','receipt','return','unassigned'] as $key) {
            $counts[] = "COUNT(CASE WHEN " . $conditions[$key] . " THEN 1 END) AS `$key`";
        }
        return array_map('intval',$this->query('SELECT '.implode(',',$counts).' FROM ('.$select.') activos',$values)->fetch());
    }

    private function retiredAssetCondition(): string
    {
        return "(estado IN ('BAJA','LEGADO_3') OR (tipo <=> 'OTRO' AND estado='LEGADO_0'))";
    }

    private function assetPendingConditions(bool $current = false): array
    {
        $cutoff = "'" . ASSET_TRACKING_STARTED_UTC . "'";
        $receiptSince = $current ? "AND (persona.iniciada_en >= $cutoff OR (" . $this->currentAssetCondition() . "))" : '';
        $departureSince = $current ? "AND s.creado_en >= $cutoff" : '';
        $draftSince = $current ? "AND d.actualizado_en >= $cutoff" : '';
        $returnSince = $current ? "AND m.creado_en >= $cutoff" : '';
        $retired = $this->retiredAssetCondition();
        $review = "m.activo_id=activos.perfil AND m.tipo='SEGURIDAD' AND m.fecha<=UTC_DATE()
            ORDER BY m.fecha DESC,m.id DESC LIMIT 1";
        $unresolved = implode(' OR ', array_map(static fn(string $key): string =>
            "COALESCE(JSON_VALUE(m.controles,'$.$key'),'PENDIENTE') NOT IN ('VERIFICADO','NO_APLICA')", ASSET_CONTROLS));
        $signed = $this->signedAssignments();
        $confirmed = $this->hasCustodyConfirmations() ? "AND NOT EXISTS (SELECT 1 FROM resguardo_confirmaciones c
            WHERE c.asignacion_id=persona.id AND c.confirmada_en IS NOT NULL)" : '';
        $conditions = [
            'owner'=>"NOT $retired AND propietario IS NULL",
            'inventory'=>"NOT $retired AND (departamento IS NULL OR ubicacion IS NULL OR (origen='equipo' AND
                (fecha_compra IS NULL OR (tipo IN ('LAPTOP','PC') AND numero_serie IS NULL)
                    OR (tipo='TELEFONO' AND imeis IS NULL))))",
            'classification'=>"NOT $retired AND (clasificacion IS NULL OR (categoria='INFORMACION'
                AND (confidencialidad IS NULL OR integridad IS NULL OR disponibilidad IS NULL)))",
            'support'=>"NOT $retired AND categoria='INFORMACION' AND NOT EXISTS (
                SELECT 1 FROM activos_apoyos l JOIN activos_control p ON p.id=l.apoyo_id
                LEFT JOIN v_inventario_actual e ON e.id=p.equipo_id
                WHERE l.informacion_id=activos.perfil AND p.estado<>'BAJA'
                    AND (p.equipo_id IS NULL OR (e.estado_operativo NOT IN ('BAJA','LEGADO_3')
                        AND (e.tipo<>'OTRO' OR e.estado_operativo<>'LEGADO_0'))))",
            'status'=>"tipo='TELEFONO' AND estado='LEGADO_0'",
            'receipt'=>"NOT $retired AND origen='equipo' AND EXISTS (
                SELECT 1 FROM asignaciones persona WHERE persona.equipo_id=activos.referencia AND persona.vigente=1
                    AND persona.responsable_id IS NOT NULL $receiptSince
                    AND NOT EXISTS (SELECT 1 FROM ($signed) f WHERE f.asignacion_id=persona.id)
                    $confirmed
                    AND NOT EXISTS (SELECT 1 FROM activos_movimientos m WHERE m.activo_id=activos.perfil AND m.asignacion_id=persona.id
                        AND m.tipo='RECEPCION' AND m.resultado='FIRMADA' AND NULLIF(TRIM(m.evidencia),'') IS NOT NULL))",
            'verification'=>"NOT $retired AND (verificado IS NULL OR DATE_ADD(verificado,INTERVAL 1 YEAR)<=UTC_DATE()
                OR (SELECT v.resultado FROM activos_movimientos v WHERE v.activo_id=activos.perfil AND v.tipo='VERIFICACION'
                    AND v.fecha<=UTC_DATE() ORDER BY v.fecha DESC,v.id DESC LIMIT 1)<>'PRESENTE')",
            'security'=>"NOT $retired AND tipo IN ('LAPTOP','PC','TELEFONO') AND COALESCE((SELECT
                NULLIF(TRIM(m.evidencia),'') IS NULL OR ($unresolved) FROM activos_movimientos m WHERE $review),1)=1",
            'disposal'=>"$retired AND NOT EXISTS (SELECT 1 FROM activos_movimientos m WHERE m.activo_id=activos.perfil
                AND m.tipo='DISPOSICION' AND NULLIF(TRIM(m.evidencia),'') IS NOT NULL
                AND (activos.origen='catalogo' OR m.baja_detalle IS NOT NULL))",
            'licenseReview'=>"categoria='SOFTWARE' AND estado<>'BAJA' AND vigencia_hasta IS NOT NULL
                AND vigencia_hasta<=DATE_ADD(UTC_DATE(),INTERVAL 90 DAY)",
            'return'=>"origen='equipo' AND EXISTS (SELECT 1 FROM asignaciones persona
                WHERE persona.equipo_id=activos.referencia AND persona.vigente=1 AND persona.responsable_id IS NOT NULL AND (
                EXISTS (SELECT 1 FROM activos_salida_items i JOIN activos_salidas s ON s.id=i.salida_id
                    WHERE i.asignacion_id=persona.id AND i.resultado='PENDIENTE' AND s.cerrado_en IS NULL $departureSince)
                OR EXISTS (SELECT 1 FROM activos_devoluciones d WHERE d.asignacion_id=persona.id AND d.movimiento_id IS NULL $draftSince)
                OR EXISTS (SELECT 1 FROM activos_movimientos m WHERE m.asignacion_id=persona.id
                    AND m.tipo='DEVOLUCION' AND m.resultado='PENDIENTE' $returnSince)))",
            'unassigned'=>"origen='equipo' AND NOT $retired AND custodio IS NULL",
            'assigned'=>"origen='equipo' AND NOT $retired AND custodio IS NOT NULL",
        ];
        $conditions['available'] = "(".$conditions['unassigned'].") AND (estado IN ('OPERATIVO','LEGADO_1','ALMACEN')
            OR (tipo IN ('LAPTOP','PC') AND estado='LEGADO_0'))";
        $conditions['review'] = implode(' OR ',array_map(static fn(string $key): string => '(' . $conditions[$key] . ')',
            ['verification','security','status','disposal'])) . " OR estado IN ('MANTENIMIENTO','LEGADO_2','DANADO','EXTRAVIADO')";
        if ($current) {
            foreach ($conditions as $key => $predicate) {
                if ($key !== 'receipt' && $key !== 'return') {
                    $conditions[$key] = '(' . $this->currentAssetCondition() . ') AND (' . $predicate . ')';
                }
            }
        }
        return $conditions;
    }

    public function assetPending(array $query): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query,['period']);
        $period = assetChoice(queryText($query,'period',10,'all'),['all','actual','nuevo','anterior'],'Etapa de seguimiento inválida.');
        $current = $period === 'actual';
        $periodCondition = $this->assetPeriodCondition($period);
        $information = $current ? '(' . $this->currentAssetCondition() . ') AND ' : '';
        $columns = ["COUNT(CASE WHEN {$information}categoria='INFORMACION' THEN 1 END) AS informationAssets"];
        foreach (array_diff_key($this->assetPendingConditions($current),array_flip(['assigned','available','review'])) as $key => $predicate) {
            $columns[] = "COUNT(CASE WHEN $predicate THEN 1 END) AS `$key`";
        }
        $counts = $this->query('SELECT ' . implode(',', $columns) . ' FROM (' . $this->assetSelect() . ') activos WHERE ' . $periodCondition)->fetch();
        if ($this->hasLicenseSchema()) { $counts['licenseReview'] = $this->managedLicensePending($period); }
        $movementPeriod = $this->assetPeriodCondition($period,'COALESCE(e.etapa_seguimiento,c.etapa_seguimiento)');
        if ($current) { $movementPeriod = "m.creado_en >= '" . ASSET_TRACKING_STARTED_UTC . "'"; }
        $counts['evidence'] = $this->query("SELECT COUNT(*) FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
            LEFT JOIN equipos e ON e.id=c.equipo_id WHERE NULLIF(TRIM(m.evidencia),'') IS NULL AND $movementPeriod")->fetchColumn();
        return array_map('intval', $counts);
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

    private function movementSelect(): string
    {
        return "SELECT m.*,c.equipo_id,c.id AS perfil,COALESCE(i.codigo_inventario,c.codigo) AS codigo,
                    COALESCE(i.modelo,c.nombre) AS nombre,u.nombre_usuario AS actor,d.asignacion_id AS acta_devolucion,
                    COALESCE(e.etapa_seguimiento,c.etapa_seguimiento) AS periodo
                FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                LEFT JOIN activos_devoluciones d ON d.movimiento_id=m.id
                LEFT JOIN equipos e ON e.id=c.equipo_id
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
            'disposal'=>$row['baja_detalle'] === null ? null : json_decode($row['baja_detalle'],true,8,JSON_THROW_ON_ERROR),
            'returnChecklist'=>($row['acta_devolucion'] ?? null) !== null,
        ];
    }

    public function assetMovements(array $query, ?string $kind = null, ?EntityId $id = null): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        queryFields($query, ['type','q','evidence','period','page']);
        $type = queryText($query, 'type', 16, 'all');
        $search = queryText($query, 'q');
        $select = $this->movementSelect() . ' WHERE 1=1';
        $parameters = [];
        $period = assetChoice(queryText($query,'period',10,'all'),['all','nuevo','anterior'],'Etapa de seguimiento inválida.');
        $select .= ' AND (' . $this->assetPeriodCondition($period,'COALESCE(e.etapa_seguimiento,c.etapa_seguimiento)') . ')';
        $evidence = assetChoice(queryText($query, 'evidence', 8, 'all'), ['all','missing'], 'Filtro de evidencia inválido.');
        if ($evidence === 'missing') { $select .= " AND NULLIF(TRIM(m.evidencia),'') IS NULL"; }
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
            $payroll = $this->responsiblePayroll('persona');
            $select .= " AND (COALESCE(i.codigo_inventario,c.codigo) LIKE ? ESCAPE '=' OR COALESCE(i.modelo,c.nombre) LIKE ? ESCAPE '='
                OR m.custodio LIKE ? ESCAPE '=' OR m.evidencia LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM asignaciones a JOIN responsables persona ON persona.id=a.responsable_id
                    WHERE a.id=m.asignacion_id AND $payroll LIKE ? ESCAPE '='))";
            array_push($parameters, ...array_fill(0, 5, searchLike($search)));
        }
        return $this->registryPage($select, $parameters, ' ORDER BY m.fecha DESC,m.id DESC', queryPage($query),
            fn(array $row): array => $this->assetMovementRecord($row));
    }

    public function assetMovement(EntityId $id): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        $row = $this->query($this->movementSelect() . ' WHERE m.id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Movimiento no encontrado.'); }
        return $this->assetMovementRecord($row);
    }

    public function addAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        if ($kind === 'equipo' && $input['type'] === 'DEVOLUCION' && $input['outcome'] === 'RECIBIDO') {
            throw new HttpFailure(409,'Usa Devolver equipo para validar el checklist y registrar el comprobante firmado.');
        }
        if ($kind === 'equipo' && $input['type'] === 'DISPOSICION') {
            throw new HttpFailure(409,'Usa Baja segura para documentar la autorización y el manejo de la información.');
        }
        return $this->transaction(function () use ($actor,$kind,$id,$input,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            return $this->recordAssetMovement($actor,$kind,$id,$input,$requestId);
        });
    }

    private function recordAssetMovement(UserId $actor, string $kind, EntityId $id, array $input, string $requestId): array
    {
        $row = $this->assetRow($kind, $id, lock: true);
        $assignmentId = null;
        $movementCustodian = $row['custodio'];
        if ($input['type'] === 'RECEPCION' && $row['custodio'] === null) {
            throw new HttpFailure(409, 'Asigna un custodio antes de registrar la recepción firmada.');
        }
        if (in_array($input['type'], ['RECEPCION','DEVOLUCION'], true)) {
            $assignmentId = $row['asignacion_id'] === null ? null : (string)$row['asignacion_id'];
            if ($kind === 'equipo') {
                $person = $input['assignmentId'] === null ? false : $this->query(
                    'SELECT r.nombre FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id
                     WHERE a.id=? AND a.equipo_id=? AND a.vigente=1 FOR UPDATE',
                    [$input['assignmentId'],$id->value])->fetch();
                if (!$person) { throw new HttpFailure(409, 'La asignación vigente cambió. Vuelve a abrir la ficha del equipo.'); }
                $assignmentId = $input['assignmentId'];
                $movementCustodian = $person['nombre'];
            }
            if ($kind === 'catalogo' && ($row['custodio'] === null || $input['version'] !== $row['version'])) {
                throw new HttpFailure(409, 'Revisa el custodio actual antes de registrar este movimiento.');
            }
        }
        if ($input['type'] === 'DISPOSICION' && !in_array($row['estado'], ['BAJA','LEGADO_3'], true)
            && !($row['tipo'] === 'OTRO' && $row['estado'] === 'LEGADO_0')) {
            throw new HttpFailure(409, 'Da de baja el activo antes de registrar su disposición.');
        }
        $profile = $this->assetProfile($row, $actor);
        $this->query('INSERT INTO activos_movimientos(activo_id,asignacion_id,tipo,fecha,resultado,custodio,detalle,evidencia,
            proveedor,autorizado_por,controles,baja_detalle,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [$profile,$assignmentId,$input['type'],$input['date'],$input['outcome'],$movementCustodian,$input['detail'],
             $input['evidence'],$input['vendor'],$input['approvedBy'],
             $input['controls'] === null ? null : json_encode($input['controls'], JSON_THROW_ON_ERROR),
             isset($input['disposal']) ? json_encode($input['disposal'],JSON_THROW_ON_ERROR) : null,$actor->value]);
        $movement = (string)$this->connection()->lastInsertId();
        if ($input['type'] === 'DEVOLUCION' && $input['outcome'] === 'RECIBIDO') {
            if ($kind === 'equipo') {
                $this->closeDestinationAssignment($id->value, $assignmentId, $actor, $requestId);
                $this->query('UPDATE equipos SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$id->value]);
            } else {
                $this->query('UPDATE activos_control SET custodio=NULL,actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?', [$profile]);
            }
        }
        $saved = $this->assetMovementRecord($this->query($this->movementSelect() . ' WHERE m.id=?', [$movement])->fetch());
        $this->changeAudit('ACTIVO_MOVIMIENTO_REGISTRADO', 'activos_movimientos', $movement, $actor, null, $saved,
            $requestId, $kind === 'equipo' ? $id->value : null);
        return $saved;
    }

    public function saveMovementEvidence(UserId $actor, EntityId $id, ?string $previous, string $evidence, string $requestId): array
    {
        $this->requireAssetSchema();
        $this->requireOperationalSchema();
        return $this->transaction(function () use ($actor,$id,$previous,$evidence,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
            $row = $this->query('SELECT m.evidencia,c.equipo_id FROM activos_movimientos m
                JOIN activos_control c ON c.id=m.activo_id WHERE m.id=? FOR UPDATE', [$id->value])->fetch();
            if (!$row) { throw new HttpFailure(404, 'Movimiento no encontrado.'); }
            if ($row['evidencia'] !== $evidence) {
                if ($row['evidencia'] !== $previous) {
                    throw new HttpFailure(409, 'La referencia cambió. Actualiza la lista antes de editarla.');
                }
                $this->query('UPDATE activos_movimientos SET evidencia=? WHERE id=?', [$evidence,$id->value]);
                $this->changeAudit('ACTIVO_EVIDENCIA_ACTUALIZADA', 'activos_movimientos', $id->value, $actor,
                    ['evidence'=>$previous], ['evidence'=>$evidence], $requestId,
                    $row['equipo_id'] === null ? null : (string)$row['equipo_id']);
            }
            return $this->assetMovementRecord($this->query($this->movementSelect() . ' WHERE m.id=? FOR UPDATE', [$id->value])->fetch());
        });
    }

    public function addAssetLink(UserId $actor, string $kind, EntityId $id, string $targetKind, EntityId $target, string $requestId): array
    {
        $this->requireAssetSchema();
        return $this->transaction(function () use ($actor,$kind,$id,$targetKind,$target,$requestId): array {
            $this->lockInventory();
            $this->lockEditor($actor);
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
            $this->lockInventory();
            $this->lockEditor($actor);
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
