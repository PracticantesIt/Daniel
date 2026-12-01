<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface EquipmentTrackingRepository
{
    public function equipmentTracking(array $query): array;
    public function equipmentTrackingDetail(array $query): array;
}

trait ReadsEquipmentTracking
{
    private function registryPage(string $select, array $parameters, string $order, int $page, callable $map): array
    {
        $total = (int)$this->query('SELECT COUNT(*) FROM (' . $select . ') coincidencias', $parameters)->fetchColumn();
        $rows = $this->query($select . $order . ' LIMIT 20 OFFSET ' . (($page - 1) * 20), $parameters)->fetchAll();
        return ['items'=>array_map($map, $rows), 'total'=>$total, 'page'=>$page, 'pageSize'=>20];
    }

    private function trackingMode(array $query): string
    {
        $mode = queryText($query, 'mode', 20, 'reassignments');
        if (!in_array($mode, ['reassignments','shared','matches','names','lines'], true)) {
            throw new HttpFailure(400, 'Vista de coincidencias inválida.');
        }
        return $mode;
    }

    private function trackingIdentifier(string $column): string
    {
        return "REGEXP_REPLACE(UPPER($column), '[^A-Z0-9]', '')";
    }

    private function trackingIdentifiers(): string
    {
        return "SELECT id AS equipo_id, 'S' AS origen," . $this->trackingIdentifier('numero_serie') . " AS valor
                FROM equipos WHERE numero_serie IS NOT NULL
                UNION ALL
                SELECT id, 'C', " . $this->trackingIdentifier('codigo_inventario') . " FROM equipos";
    }

    private function comparableResponsibleName(string $column): string
    {
        return "REGEXP_REPLACE($column,'[[:space:][:punct:]]+','') COLLATE utf8mb4_unicode_ci";
    }

    public function equipmentTracking(array $query): array
    {
        queryFields($query, ['mode','q','page','includeAvailable']);
        $mode = $this->trackingMode($query);
        $search = queryText($query, 'q');
        $page = queryPage($query);
        $availabilityFilter = assetChoice(queryText($query,'includeAvailable',1,'1'),['0','1'],'Filtro de disponibilidad inválido.') === '0'
            ? " AND (i.estado_operativo NOT IN ('OPERATIVO','ALMACEN','LEGADO_1')
                OR EXISTS (SELECT 1 FROM asignaciones actual WHERE actual.equipo_id=i.id
                    AND actual.vigente=1 AND actual.responsable_id IS NOT NULL))"
            : '';
        $select = match ($mode) {
            'reassignments' => "SELECT i.id AS clave,i.modelo AS titulo,
                    COALESCE(i.numero_serie,(SELECT MIN(imei) FROM equipo_imeis WHERE equipo_id=i.id),'') AS detalle,
                    COUNT(DISTINCT a.responsable_id) AS cantidad,MIN(a.iniciada_en) AS desde,MAX(a.iniciada_en) AS ultimo
                FROM v_inventario_actual i JOIN asignaciones a ON a.equipo_id=i.id
                WHERE a.responsable_id IS NOT NULL" . $availabilityFilter . " GROUP BY i.id,i.modelo,i.numero_serie
                HAVING COUNT(DISTINCT a.responsable_id)>1",
            'shared' => "SELECT r.id AS clave,r.nombre AS titulo,COALESCE(MAX(ar.nombre),'') AS detalle,
                    COUNT(*) AS cantidad,MIN(a.iniciada_en) AS desde,MAX(a.iniciada_en) AS ultimo
                FROM asignaciones a JOIN responsables r ON r.id=a.responsable_id JOIN areas ar ON ar.id=a.area_id
                WHERE a.vigente=1 GROUP BY r.id,r.nombre",
            'matches' => "SELECT CONCAT(n.origen,':',n.valor) AS clave,n.valor AS titulo,
                    CASE n.origen WHEN 'S' THEN 'Serie equivalente' ELSE 'Código equivalente' END AS detalle,
                    COUNT(*) AS cantidad,MIN(e.creado_en) AS desde,MAX(e.actualizado_en) AS ultimo
                FROM (" . $this->trackingIdentifiers() . ") n JOIN equipos e ON e.id=n.equipo_id
                WHERE CHAR_LENGTH(n.valor)>=5 GROUP BY n.origen,n.valor HAVING COUNT(*)>1",
            'names' => "SELECT MIN(r.id) AS clave,MIN(r.nombre) AS titulo,'Coincidencia de nombre' AS detalle,
                    COUNT(*) AS cantidad,MIN(r.creado_en) AS desde,MAX(r.actualizado_en) AS ultimo
                FROM responsables r WHERE r.activo=1 AND r.tipo='PERSONA'
                GROUP BY " . $this->comparableResponsibleName('r.nombre') . ' HAVING COUNT(*)>1',
            'lines' => "SELECT l.id AS clave,l.numero_e164 AS titulo,'Historial de línea' AS detalle,
                    COUNT(DISTINCT el.equipo_id) AS cantidad,MIN(el.iniciada_en) AS desde,MAX(el.iniciada_en) AS ultimo
                FROM equipo_lineas el JOIN lineas_telefonicas l ON l.id=el.linea_id
                GROUP BY l.id,l.numero_e164 HAVING COUNT(DISTINCT el.equipo_id)>1",
        };
        $wrapped = 'SELECT * FROM (' . $select . ') grupos';
        $parameters = [];
        if ($search !== '') {
            $wrapped .= " WHERE titulo LIKE ? ESCAPE '=' OR CONVERT(detalle USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=' OR CAST(clave AS CHAR)=?";
            $parameters = [searchLike($search), searchLike($search), $search];
            if ($mode === 'reassignments') {
                $wrapped .= " OR EXISTS (SELECT 1 FROM asignaciones buscar JOIN responsables persona ON persona.id=buscar.responsable_id
                    WHERE buscar.equipo_id=grupos.clave AND persona.nombre LIKE ? ESCAPE '=')
                    OR EXISTS (SELECT 1 FROM equipos equipo WHERE equipo.id=grupos.clave
                        AND CONVERT(equipo.codigo_inventario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')";
                array_push($parameters,searchLike($search),searchLike($search));
            }
        }
        return $this->registryPage($wrapped, $parameters, ' ORDER BY ultimo DESC,clave DESC', $page,
            static fn(array $row): array => [
                'key'=>(string)$row['clave'], 'title'=>$row['titulo'], 'detail'=>$row['detalle'],
                'count'=>(int)$row['cantidad'], 'from'=>$row['desde'], 'latest'=>$row['ultimo'],
            ]);
    }

    private function assignmentSelect(): string
    {
        return "SELECT a.id AS movimiento_id,i.id AS equipo_id,i.codigo_inventario,i.modelo,i.tipo,
                    a.responsable_id,r.nombre AS responsable,ar.nombre AS area,u.nombre AS ubicacion,
                    a.iniciada_en AS desde,a.finalizada_en AS hasta,entrega.nombre_usuario AS entregado_por,
                    cierre.nombre_usuario AS cerrado_por
                FROM asignaciones a JOIN v_inventario_actual i ON i.id=a.equipo_id
                LEFT JOIN responsables r ON r.id=a.responsable_id
                JOIN areas ar ON ar.id=a.area_id JOIN ubicaciones u ON u.id=a.ubicacion_id
                JOIN usuarios entrega ON entrega.id=a.entregado_por
                LEFT JOIN usuarios cierre ON cierre.id=a.cerrado_por";
    }

    private function trackingRow(array $row): array
    {
        return [
            'id'=>(string)$row['movimiento_id'], 'equipmentId'=>(string)$row['equipo_id'],
            'code'=>$row['codigo_inventario'], 'model'=>$row['modelo'], 'type'=>$row['tipo'],
            'responsible'=>$row['responsable'], 'area'=>$row['area'], 'location'=>$row['ubicacion'],
            'responsibleId'=>isset($row['responsable_id']) ? (string)$row['responsable_id'] : null,
            'from'=>$row['desde'], 'until'=>$row['hasta'],
            'deliveredBy'=>$row['entregado_por'], 'closedBy'=>$row['cerrado_por'],
        ];
    }

    public function equipmentTrackingDetail(array $query): array
    {
        queryFields($query, ['mode','key','page']);
        $mode = $this->trackingMode($query);
        $key = queryText($query, 'key', 112);
        $page = queryPage($query);
        if ($mode === 'matches') {
            if (!preg_match('/^([SC]):([A-Z0-9]{5,100})$/D', $key, $match)) {
                throw new HttpFailure(400, 'Identificador de coincidencia inválido.');
            }
            $identifier = $this->trackingIdentifier($match[1] === 'S' ? 'i.numero_serie' : 'i.codigo_inventario');
            $select = "SELECT i.id AS movimiento_id,i.id AS equipo_id,i.codigo_inventario,i.modelo,i.tipo,
                        i.responsable,i.area,i.ubicacion,i.creado_en AS desde,NULL AS hasta,
                        NULL AS entregado_por,NULL AS cerrado_por
                    FROM v_inventario_actual i WHERE CAST($identifier AS BINARY)=CAST(? AS BINARY)";
            $parameters = [$match[2]];
        } elseif ($mode === 'lines') {
            $select = "SELECT el.id AS movimiento_id,i.id AS equipo_id,i.codigo_inventario,i.modelo,i.tipo,
                        NULL AS responsable,NULL AS area,NULL AS ubicacion,
                        el.iniciada_en AS desde,el.finalizada_en AS hasta,
                        NULL AS entregado_por,NULL AS cerrado_por
                    FROM equipo_lineas el JOIN v_inventario_actual i ON i.id=el.equipo_id WHERE el.linea_id=?";
            $parameters = [(new EntityId($key))->value];
        } elseif ($mode === 'names') {
            $select = $this->assignmentSelect() . " JOIN responsables referencia ON referencia.id=?
                WHERE r.activo=1 AND r.tipo='PERSONA' AND " .
                $this->comparableResponsibleName('r.nombre') . '=' . $this->comparableResponsibleName('referencia.nombre');
            $parameters = [(new EntityId($key))->value];
        } else {
            $select = $this->assignmentSelect() . ($mode === 'shared'
                ? ' WHERE a.responsable_id=? AND a.vigente=1'
                : ' WHERE a.equipo_id=?');
            $parameters = [(new EntityId($key))->value];
        }
        return $this->registryPage($select, $parameters, ' ORDER BY desde DESC,movimiento_id DESC', $page,
            fn(array $row): array => $this->trackingRow($row));
    }
}

function handleEquipmentTracking(string $method, string $path, array $query, EquipmentTrackingRepository $repo): array
{
    if ($method === 'GET' && $path === '/tracking') { return [200, $repo->equipmentTracking($query)]; }
    if ($method === 'GET' && $path === '/tracking/detail') { return [200, $repo->equipmentTrackingDetail($query)]; }
    throw new HttpFailure(404, 'Recurso no encontrado.');
}
