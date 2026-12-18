<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Listados de activos y personas, filtros por periodo, tablero y pendientes. */
trait ListsAssets
{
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
}
