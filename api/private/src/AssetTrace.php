<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const TRACE_TYPES = [
    'ALTA'=>'Alta', 'ENTREGA'=>'Entrega', 'TRANSFERENCIA'=>'Transferencia', 'UBICACION'=>'Cambio de ubicación',
    'DEVOLUCION'=>'Devolución', 'REPARACION'=>'Reparación', 'BAJA'=>'Baja', 'DISPOSICION'=>'Disposición final',
    'RECEPCION'=>'Recepción firmada', 'INCIDENTE'=>'Incidente', 'VERIFICACION'=>'Verificación física',
    'SEGURIDAD'=>'Revisión de seguridad', 'CAMBIO'=>'Cambio técnico', 'CUSTODIA_CERRADA'=>'Custodia cerrada',
];

interface AssetTraceRepository
{
    public function assetTracePage(array $query): array;
}

trait ReadsAssetTrace
{
    private function assetTraceSelect(): string
    {
        $previous = "JSON_VALUE(a.antes,'$.responsibleId')";
        $next = "JSON_VALUE(a.despues,'$.responsibleId')";
        $oldLocation = "JSON_VALUE(a.antes,'$.locationId')";
        $newLocation = "JSON_VALUE(a.despues,'$.locationId')";
        return "SELECT 'auditoria' AS fuente,a.id,'equipo' AS origen,a.equipo_id AS activo_id,v.modelo AS nombre,
                    CASE
                        WHEN a.accion='EQUIPO_CREADO' THEN 'ALTA'
                        WHEN a.accion='EQUIPO_BAJA' THEN 'BAJA'
                        WHEN a.accion='ASIGNACION_CERRADA' THEN 'CUSTODIA_CERRADA'
                        WHEN $previous IS NULL AND $next IS NOT NULL THEN 'ENTREGA'
                        WHEN NOT ($previous <=> $next) THEN 'TRANSFERENCIA'
                        WHEN NOT ($oldLocation <=> $newLocation) THEN 'UBICACION'
                        ELSE 'CAMBIO'
                    END AS tipo,
                    DATE(a.ocurrido_en) AS fecha,a.ocurrido_en AS registrado,actor.nombre_usuario AS actor,
                    NULL AS resultado,r0.nombre AS anterior,r1.nombre AS actual,l0.nombre AS ubicacion_anterior,
                    l1.nombre AS ubicacion_actual,a.motivo AS detalle,NULL AS evidencia
                FROM auditoria_eventos a JOIN v_inventario_actual v ON v.id=a.equipo_id
                LEFT JOIN usuarios actor ON actor.id=a.actor_usuario_id
                LEFT JOIN responsables r0 ON r0.id=$previous LEFT JOIN responsables r1 ON r1.id=$next
                LEFT JOIN ubicaciones l0 ON l0.id=$oldLocation LEFT JOIN ubicaciones l1 ON l1.id=$newLocation
                WHERE a.accion IN ('EQUIPO_CREADO','EQUIPO_BAJA','ASIGNACION_CAMBIADA','ASIGNACION_CERRADA')
                    AND NOT (a.accion='ASIGNACION_CERRADA' AND EXISTS (
                        SELECT 1 FROM activos_movimientos m WHERE m.asignacion_id=a.entidad_id AND m.tipo='DEVOLUCION' AND m.resultado='RECIBIDO'
                    ))
                UNION ALL
                SELECT 'movimiento',m.id,IF(c.equipo_id IS NULL,'catalogo','equipo'),COALESCE(c.equipo_id,c.id),
                    COALESCE(v.modelo,c.nombre),IF(m.tipo='CAMBIO' AND m.resultado='UBICACION','UBICACION',m.tipo),
                    m.fecha,m.creado_en,actor.nombre_usuario,m.resultado,m.custodio,NULL,NULL,NULL,
                    CONCAT_WS(' · ',NULLIF(m.detalle,''),NULLIF(m.proveedor,'')),m.evidencia
                FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                LEFT JOIN v_inventario_actual v ON v.id=c.equipo_id JOIN usuarios actor ON actor.id=m.actor_id";
    }

    private function assetTraceRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'],'source'=>$row['fuente'],'kind'=>$row['origen'],'assetId'=>(string)$row['activo_id'],
            'name'=>$row['nombre'],'type'=>$row['tipo'],'typeLabel'=>TRACE_TYPES[$row['tipo']],'date'=>$row['fecha'],
            'recordedAt'=>$row['registrado'],'actor'=>$row['actor'],'outcome'=>$row['resultado'],
            'from'=>$row['anterior'],'to'=>$row['actual'],'oldLocation'=>$row['ubicacion_anterior'],'newLocation'=>$row['ubicacion_actual'],
            'detail'=>$row['detalle'] === '' ? null : $row['detalle'],'evidence'=>$row['evidencia'],
        ];
    }

    public function assetTracePage(array $query): array
    {
        $this->requireAssetSchema();
        queryFields($query,['q','type','page']);
        $search = queryText($query,'q',100);
        $type = assetChoice(queryText($query,'type',24,'all'),['all',...array_keys(TRACE_TYPES)],'Tipo de trazabilidad inválido.');
        $sql = 'SELECT * FROM (' . $this->assetTraceSelect() . ') trazabilidad WHERE 1=1';
        $args = [];
        if ($type !== 'all') { $sql .= ' AND tipo=?'; $args[]=$type; }
        if ($search !== '') {
            $sql .= " AND (CAST(activo_id AS CHAR)=? OR nombre LIKE ? ESCAPE '=' OR anterior LIKE ? ESCAPE '=' OR actual LIKE ? ESCAPE '=')";
            array_push($args,$search,...array_fill(0,3,searchLike($search)));
        }
        return $this->registryPage($sql,$args,' ORDER BY fecha DESC,registrado DESC,fuente,id DESC',queryPage($query),
            fn(array $row): array => $this->assetTraceRecord($row));
    }

    private function assetTraceForReport(int $limit): array
    {
        $rows = $this->query('SELECT * FROM ('.$this->assetTraceSelect().') trazabilidad
            ORDER BY fecha DESC,registrado DESC,fuente,id DESC LIMIT '.($limit+1))->fetchAll();
        if (count($rows) > $limit) { throw new HttpFailure(409,'El informe completo excede el límite de movimientos.'); }
        return array_map(fn(array $row): array => $this->assetTraceRecord($row),$rows);
    }
}
