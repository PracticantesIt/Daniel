<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface EquipmentReportRepository
{
    public function equipmentReport(string $report, array $query): array;
    public function equipmentLabelDelivery(EntityId $id, ?EntityId $assignment): array;
}

trait ReadsEquipmentReports
{
    /**
     * Valor del parque por área. El importe de cada equipo es el de su resguardo más reciente; los equipos sin
     * resguardo con importe se cuentan aparte. Las monedas no se convierten: MXN y USD van en columnas separadas.
     */
    private function parkValueReport(array $query): array
    {
        queryFields($query,['export']);
        $rows = $this->query("SELECT COALESCE(ar.nombre,'Sin área') AS area,COUNT(*) AS equipos,COUNT(v.monto) AS valorados,
                COALESCE(SUM(CASE WHEN v.moneda='MXN' THEN v.monto END),0) AS mxn,
                COALESCE(SUM(CASE WHEN v.moneda='USD' THEN v.monto END),0) AS usd
            FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id
            LEFT JOIN asignaciones a ON a.id=(SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1
                ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
            LEFT JOIN areas ar ON ar.id=a.area_id
            LEFT JOIN (SELECT d.equipo_id,d.precio_monto AS monto,d.moneda FROM resguardos d
                WHERE d.id=(SELECT MAX(x.id) FROM resguardos x WHERE x.equipo_id=d.equipo_id AND x.precio_monto IS NOT NULL)) v ON v.equipo_id=e.id
            WHERE s.codigo NOT IN ('BAJA','LEGADO_3')
            GROUP BY ar.id,ar.nombre ORDER BY (ar.id IS NULL),ar.nombre")->fetchAll();
        $items = array_map(static fn(array $row): array => ['area'=>$row['area'],'equipment'=>(int)$row['equipos'],'valued'=>(int)$row['valorados'],
            'mxn'=>number_format((float)$row['mxn'],2,'.',''),'usd'=>number_format((float)$row['usd'],2,'.','')],$rows);
        return ['items'=>$items,'totals'=>['equipment'=>array_sum(array_column($items,'equipment')),'valued'=>array_sum(array_column($items,'valued')),
            'mxn'=>number_format(array_sum(array_map('floatval',array_column($items,'mxn'))),2,'.',''),
            'usd'=>number_format(array_sum(array_map('floatval',array_column($items,'usd'))),2,'.','')]];
    }

    public function equipmentReport(string $report, array $query): array
    {
        if ($report === 'value') { return $this->parkValueReport($query); }
        $purchases = $report === 'purchases';
        queryFields($query, $purchases ? ['q','type','from','to','page','export'] : ['q','page','export']);
        $pattern = queryText($query,'q');
        $export = assetChoice(queryText($query,'export',1,'0'),['0','1'],'Formato de reporte inválido.') === '1';
        $page = queryPage($query);
        $args = [];
        $payroll = $this->responsiblePayroll('r');
        $columns = "e.id AS equipo_id,t.codigo AS tipo,m.nombre AS modelo,e.numero_serie,
            r.id AS responsable_id,r.nombre AS responsable,$payroll AS nomina,ar.nombre AS area";
        $inventory = 'FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id
            JOIN estados_equipo s ON s.id=e.estado_id';
        if ($purchases) {
            $this->requireAssetSchema();
            $date = $this->hasEquipmentPurchaseSchema() ? 'COALESCE(e.fecha_compra,c.fecha_compra)' : 'c.fecha_compra';
            $sql = "SELECT $columns,$date AS fecha_compra,NULL AS telefono $inventory
                LEFT JOIN activos_control c ON c.equipo_id=e.id
                LEFT JOIN asignaciones a ON a.equipo_id=e.id AND a.vigente=1 AND a.responsable_id IS NOT NULL
                LEFT JOIN responsables r ON r.id=a.responsable_id LEFT JOIN areas ar ON ar.id=a.area_id
                WHERE $date IS NOT NULL";
            $type = assetChoice(queryText($query,'type',10,'all'),['all','LAPTOP','PC','TELEFONO','OTRO'],'Tipo de equipo inválido.');
            if ($type !== 'all') { $sql .= ' AND t.codigo=?'; $args[] = $type; }
            $from = queryText($query,'from',10);
            $to = queryText($query,'to',10);
            if ($from !== '' && $to !== '' && $from > $to) { throw new HttpFailure(400,'Revisa el rango de fechas de compra.'); }
            if ($from !== '') { $sql .= " AND $date>=?"; $args[] = assetDate($from); }
            if ($to !== '') { $sql .= " AND $date<=?"; $args[] = assetDate($to); }
            $order = ' ORDER BY (responsable_id IS NULL),responsable,fecha_compra DESC,equipo_id,responsable_id';
        } elseif ($report === 'payroll') {
            $sql = "SELECT $columns,NULL AS fecha_compra,NULL AS telefono $inventory
                JOIN asignaciones a ON a.equipo_id=e.id AND a.vigente=1
                JOIN responsables r ON r.id=a.responsable_id AND r.activo=1 AND r.tipo='PERSONA'
                JOIN areas ar ON ar.id=a.area_id
                WHERE s.codigo NOT IN ('BAJA','LEGADO_3')".($this->hasIdentitySchema() ? ' AND r.numero_nomina IS NULL' : '');
            $order = ' ORDER BY responsable,responsable_id,equipo_id';
        } else {
            $sql = "SELECT $columns,NULL AS fecha_compra,l.numero_e164 AS telefono $inventory
                JOIN asignaciones a ON a.equipo_id=e.id AND a.vigente=1
                JOIN responsables r ON r.id=a.responsable_id AND r.activo=1 AND r.tipo='PERSONA'
                JOIN areas ar ON ar.id=a.area_id
                JOIN equipo_lineas el ON el.equipo_id=e.id AND el.vigente=1
                JOIN lineas_telefonicas l ON l.id=el.linea_id AND l.activo=1
                WHERE t.codigo='TELEFONO' AND s.codigo NOT IN ('BAJA','LEGADO_3')";
            $order = ' ORDER BY responsable,responsable_id,telefono,equipo_id';
        }
        if ($pattern !== '') {
            $sql .= " AND (".$this->responsibleMatches('r')." OR m.nombre LIKE ? ESCAPE '=' OR ar.nombre LIKE ? ESCAPE '='
                OR CONVERT(e.numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='";
            array_push($args,...array_fill(0,5,searchLike($pattern)));
            if ($report === 'phones') { $sql .= " OR CONVERT(l.numero_e164 USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='"; $args[] = searchLike($pattern); }
            $sql .= ')';
        }
        $map = static fn(array $row): array => [
            'id'=>(string)$row['equipo_id'],'type'=>$row['tipo'],'model'=>$row['modelo'],'serial'=>$row['numero_serie'],
            'personId'=>$row['responsable_id'] === null ? null : (string)$row['responsable_id'],
            'person'=>$row['responsable'],'payroll'=>$row['nomina'],'area'=>$row['area'],
            'purchaseDate'=>$row['fecha_compra'],'phone'=>$row['telefono'],
        ];
        if (!$export) { return $this->registryPage($sql,$args,$order,$page,$map); }
        $rows = $this->query($sql.$order.' LIMIT 10001',$args)->fetchAll();
        if (count($rows) > 10000) { throw new HttpFailure(409,'Acota los filtros para exportar hasta 10,000 filas.'); }
        return ['items'=>array_map($map,$rows),'total'=>count($rows),'page'=>1,'pageSize'=>10000];
    }

    public function equipmentLabelDelivery(EntityId $id, ?EntityId $assignment): array
    {
        $equipment = $this->equipment($id);
        $record = $equipment->jsonSerialize();
        $delivered = $record['stateCode'] === 'ALMACEN'
            ? ($record['warehouseReturner'] ?? $record['responsible']) : $record['responsible'];
        $defaults = ['equipment'=>$equipment,'deliveredBy'=>$delivered,'receivedBy'=>null,'area'=>$record['area']];
        if ($assignment === null && !in_array($record['stateCode'],['ALMACEN','MANTENIMIENTO'],true)) { return $defaults; }
        $ready = $this->query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
            AND TABLE_NAME='activos_devoluciones'")->fetchColumn();
        if (!$ready) { return $defaults; }
        $condition = $assignment === null ? '' : ' AND d.asignacion_id=?';
        $args = $assignment === null ? [$id->value] : [$id->value,$assignment->value];
        $receipt = $this->query("SELECT JSON_VALUE(d.recepcion,'$.deliveredBy') AS deliveredBy,
            JSON_VALUE(d.recepcion,'$.receivedBy') AS receivedBy,JSON_VALUE(d.datos,'$.area') AS area
            FROM activos_devoluciones d JOIN asignaciones a ON a.id=d.asignacion_id
            WHERE a.equipo_id=? AND d.movimiento_id IS NOT NULL$condition
            ORDER BY d.movimiento_id DESC LIMIT 1",$args)->fetch();
        if ($assignment !== null && !$receipt) { throw new HttpFailure(404,'No se encontró una devolución cerrada para este equipo.'); }
        if (!$receipt || ($assignment === null && $delivered !== null && $receipt['deliveredBy'] !== $delivered)) { return $defaults; }
        return ['equipment'=>$equipment,'deliveredBy'=>$receipt['deliveredBy'] ?? $delivered,'receivedBy'=>$receipt['receivedBy'],
            'area'=>$receipt['area'] ?? $record['area']];
    }
}
