<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

const TRACE_TYPES = [
    'ALTA'=>'Alta', 'ENTREGA'=>'Entrega', 'TRANSFERENCIA'=>'Transferencia', 'AREA'=>'Cambio de área', 'UBICACION'=>'Cambio de ubicación',
    'DEVOLUCION'=>'Devolución', 'REPARACION'=>'Reparación', 'BAJA'=>'Baja', 'DISPOSICION'=>'Disposición final',
    'RECEPCION'=>'Recepción firmada', 'INCIDENTE'=>'Incidente', 'VERIFICACION'=>'Verificación física',
    'CONFIRMACION_RESGUARDO'=>'Resguardo confirmado por enlace',
    'FIRMA_ACTA_DEVOLUCION'=>'Acta de devolución firmada por enlace',
    'SEGURIDAD'=>'Revisión de seguridad', 'CAMBIO'=>'Cambio técnico', 'CUSTODIA_CERRADA'=>'Custodia cerrada',
    'LEGADO'=>'Movimiento del programa anterior',
    'LICENCIA_ASIGNADA'=>'Licencia asignada', 'LICENCIA_LIBERADA'=>'Cupo liberado',
    'LICENCIA_INSTALACIONES_ACTUALIZADAS'=>'Instalaciones de licencia actualizadas',
    'LICENCIA_RENOVADA'=>'Licencia renovada', 'LICENCIA_CERRADA'=>'Licencia cerrada',
];

interface AssetTraceRepository
{
    public function assetTracePage(array $query): array;
    public function assetTraceOptions(): array;
    public function assetTraceOptionSearch(string $group, string $search): array;
}

trait ReadsAssetTrace
{
    private function assetTraceSelect(): string
    {
        $previous = "JSON_VALUE(a.antes,'$.responsibleId')";
        $next = "JSON_VALUE(a.despues,'$.responsibleId')";
        $oldLocation = "JSON_VALUE(a.antes,'$.locationId')";
        $newLocation = "JSON_VALUE(a.despues,'$.locationId')";
        $oldArea = "JSON_VALUE(a.antes,'$.areaId')";
        $newArea = "JSON_VALUE(a.despues,'$.areaId')";
        $legacyDate = "CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.fechaOriginal') END";
        $recorded = "COALESCE(STR_TO_DATE($legacyDate,'%Y-%m-%d %H:%i:%s.%f'),a.ocurrido_en)";
        $oldPayroll = $this->responsiblePayroll('r0');
        $nextPayroll = $this->responsiblePayroll('r1');
        $actorPayroll = $this->responsiblePayroll('operador');
        $movementPayroll = $this->responsiblePayroll('custodio');
        $licensePayroll = $this->responsiblePayroll('destino');
        return "SELECT 'auditoria' AS fuente,a.id,'equipo' AS origen,a.equipo_id AS activo_id,v.modelo AS nombre,
                    CASE
                        WHEN a.entidad='bitacora_legacy' THEN 'LEGADO'
                        WHEN a.accion='EQUIPO_CREADO' THEN 'ALTA'
                        WHEN a.accion='EQUIPO_BAJA' THEN 'BAJA'
                        WHEN a.accion='RESGUARDO_CONFIRMADO_POR_ENLACE' THEN 'CONFIRMACION_RESGUARDO'
                        WHEN a.accion='ACTA_DEVOLUCION_FIRMADA' THEN 'FIRMA_ACTA_DEVOLUCION'
                        WHEN a.accion IN ('EQUIPO_ACTUALIZADO','LINEA_CAMBIADA','LINEA_RETIRADA') THEN 'CAMBIO'
                        WHEN a.accion='ASIGNACION_CERRADA' THEN 'CUSTODIA_CERRADA'
                        WHEN $previous IS NULL AND $next IS NOT NULL THEN 'ENTREGA'
                        WHEN NOT ($previous <=> $next) THEN 'TRANSFERENCIA'
                        WHEN NOT ($oldArea <=> $newArea) THEN 'AREA'
                        WHEN NOT ($oldLocation <=> $newLocation) THEN 'UBICACION'
                        ELSE 'CAMBIO'
                    END AS tipo,
                    DATE($recorded) AS fecha,$recorded AS registrado,
                    COALESCE(actor.nombre_usuario,CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.cuentaOriginal') END) AS actor,
                    NULL AS resultado,r0.nombre AS anterior,COALESCE(JSON_VALUE(a.despues,'$.custodian'),r1.nombre) AS actual,l0.nombre AS ubicacion_anterior,
                    l1.nombre AS ubicacion_actual,a.motivo AS detalle,NULL AS evidencia,
                    v.numero_serie AS serie,
                    (SELECT GROUP_CONCAT(imei ORDER BY ranura SEPARATOR ', ') FROM equipo_imeis WHERE equipo_id=v.id) AS imeis,
                    COALESCE(JSON_VALUE(a.antes,'$.areaName'),ar0.nombre) AS area_anterior,
                    COALESCE(JSON_VALUE(a.despues,'$.areaName'),ar1.nombre) AS area_nueva,v.area AS area_actual,
                    e.etapa_seguimiento AS periodo,a.ocurrido_en AS capturado_en,NULL AS equipo_vinculado,
                    CONCAT_WS(',',$oldPayroll,$nextPayroll,$actorPayroll) AS nominas
                FROM auditoria_eventos a JOIN v_inventario_actual v ON v.id=a.equipo_id
                JOIN equipos e ON e.id=a.equipo_id
                LEFT JOIN usuarios actor ON actor.id=a.actor_usuario_id
                LEFT JOIN responsables operador ON operador.id=actor.responsable_id
                LEFT JOIN responsables r0 ON r0.id=$previous LEFT JOIN responsables r1 ON r1.id=$next
                LEFT JOIN ubicaciones l0 ON l0.id=$oldLocation LEFT JOIN ubicaciones l1 ON l1.id=$newLocation
                LEFT JOIN areas ar0 ON ar0.id=$oldArea LEFT JOIN areas ar1 ON ar1.id=$newArea
                WHERE (a.entidad='bitacora_legacy' OR a.accion IN
                    ('EQUIPO_CREADO','EQUIPO_ACTUALIZADO','EQUIPO_BAJA','ASIGNACION_CAMBIADA','ASIGNACION_CERRADA','LINEA_CAMBIADA',
                        'LINEA_RETIRADA','RESGUARDO_CONFIRMADO_POR_ENLACE','ACTA_DEVOLUCION_FIRMADA'))
                    AND NOT (a.accion='ASIGNACION_CERRADA' AND EXISTS (
                        SELECT 1 FROM activos_movimientos m WHERE m.asignacion_id=a.entidad_id AND m.tipo='DEVOLUCION' AND m.resultado='RECIBIDO'
                    ))
                UNION ALL
                SELECT 'movimiento',m.id,IF(c.equipo_id IS NULL,'catalogo','equipo'),COALESCE(c.equipo_id,c.id),
                    COALESCE(v.modelo,c.nombre),IF(m.tipo='CAMBIO' AND m.resultado='UBICACION','UBICACION',m.tipo),
                    m.fecha,m.creado_en,actor.nombre_usuario,m.resultado,m.custodio,NULL,NULL,NULL,
                    CONCAT_WS(' · ',NULLIF(m.detalle,''),NULLIF(m.proveedor,'')),m.evidencia,
                    v.numero_serie,
                    (SELECT GROUP_CONCAT(imei ORDER BY ranura SEPARATOR ', ') FROM equipo_imeis WHERE equipo_id=v.id),
                    ma.nombre,NULL,COALESCE(v.area,c.departamento),COALESCE(e.etapa_seguimiento,c.etapa_seguimiento),m.creado_en,NULL,
                    CONCAT_WS(',',$movementPayroll,$actorPayroll)
                FROM activos_movimientos m JOIN activos_control c ON c.id=m.activo_id
                LEFT JOIN equipos e ON e.id=c.equipo_id
                LEFT JOIN v_inventario_actual v ON v.id=c.equipo_id
                LEFT JOIN asignaciones asignacion ON asignacion.id=m.asignacion_id
                LEFT JOIN responsables custodio ON custodio.id=asignacion.responsable_id
                LEFT JOIN areas ma ON ma.id=asignacion.area_id JOIN usuarios actor ON actor.id=m.actor_id
                LEFT JOIN responsables operador ON operador.id=actor.responsable_id
                UNION ALL
                SELECT 'auditoria',a.id,'catalogo',c.id,c.nombre,
                    CASE WHEN a.accion='ACTIVO_CREADO' THEN 'ALTA'
                         WHEN a.accion IN ('LICENCIA_ASIGNADA','LICENCIA_LIBERADA','LICENCIA_RENOVADA','LICENCIA_CERRADA',
                             'LICENCIA_INSTALACIONES_ACTUALIZADAS') THEN a.accion
                         WHEN JSON_VALUE(a.despues,'$.status')='BAJA' AND JSON_VALUE(a.antes,'$.status')<>'BAJA' THEN 'BAJA'
                         WHEN NOT (JSON_VALUE(a.antes,'$.department') <=> JSON_VALUE(a.despues,'$.department')) THEN 'AREA'
                         WHEN NOT (JSON_VALUE(a.antes,'$.location') <=> JSON_VALUE(a.despues,'$.location')) THEN 'UBICACION'
                         ELSE 'CAMBIO' END,
                    DATE(a.ocurrido_en),a.ocurrido_en,actor.nombre_usuario,NULL,
                    JSON_VALUE(a.antes,'$.custodian'),JSON_VALUE(a.despues,'$.custodian'),
                    JSON_VALUE(a.antes,'$.location'),JSON_VALUE(a.despues,'$.location'),a.motivo,JSON_VALUE(a.despues,'$.evidence'),
                    dev.numero_serie,(SELECT GROUP_CONCAT(i.imei ORDER BY i.ranura SEPARATOR ', ') FROM equipo_imeis i WHERE i.equipo_id=dev.id),
                    JSON_VALUE(a.antes,'$.department'),JSON_VALUE(a.despues,'$.department'),c.departamento,
                    c.etapa_seguimiento,a.ocurrido_en,dev.id,CONCAT_WS(',',$licensePayroll,$actorPayroll)
                FROM activos_control c JOIN auditoria_eventos a ON a.entidad='activos_control' AND a.entidad_id=CAST(c.id AS CHAR)
                LEFT JOIN usuarios actor ON actor.id=a.actor_usuario_id
                LEFT JOIN responsables operador ON operador.id=actor.responsable_id
                LEFT JOIN responsables destino ON JSON_VALUE(a.despues,'$.mode')='PERSONA'
                    AND destino.id=JSON_VALUE(a.despues,'$.targetId')
                LEFT JOIN equipos dev ON dev.id=a.equipo_id
                WHERE c.equipo_id IS NULL AND a.accion IN ('ACTIVO_CREADO','ACTIVO_ACTUALIZADO',
                    'LICENCIA_ASIGNADA','LICENCIA_LIBERADA','LICENCIA_RENOVADA','LICENCIA_CERRADA','LICENCIA_INSTALACIONES_ACTUALIZADAS')";
    }

    private function assetTraceRecord(array $row): array
    {
        return [
            'id'=>(string)$row['id'],'source'=>$row['fuente'],'kind'=>$row['origen'],'assetId'=>(string)$row['activo_id'],
            'name'=>$row['nombre'],'type'=>$row['tipo'],'typeLabel'=>TRACE_TYPES[$row['tipo']],'date'=>$row['fecha'],
            'recordedAt'=>$row['registrado'],'actor'=>$row['actor'],'outcome'=>$row['resultado'],
            'from'=>$row['anterior'],'to'=>$row['actual'],'oldLocation'=>$row['ubicacion_anterior'],'newLocation'=>$row['ubicacion_actual'],
            'detail'=>$row['detalle'] === '' ? null : $row['detalle'],'evidence'=>$row['evidencia'],
            'serial'=>$row['serie'],'imeis'=>$row['imeis'],'oldArea'=>$row['area_anterior'],
            'newArea'=>$row['area_nueva'],'currentArea'=>$row['area_actual'],
        ];
    }

    public function assetTracePage(array $query): array
    {
        $this->requireAssetSchema();
        queryFields($query,['q','type','user','serial','area','users','serials','areas','order','page',
            'equipmentId','catalogId','from','to','period','evidence','export']);
        $export = assetChoice(queryText($query,'export',1,'0'),['0','1'],'Formato de trazabilidad inválido.') === '1';
        $search = queryText($query,'q',100);
        $type = assetChoice(queryText($query,'type',40,'all'),['all',...array_keys(TRACE_TYPES)],'Tipo de trazabilidad inválido.');
        $user = queryText($query,'user',100);
        $serial = queryText($query,'serial',100);
        $area = queryText($query,'area',100);
        $order = assetChoice(queryText($query,'order',8,'newest'),['newest','oldest'],'Orden de trazabilidad inválido.');
        $sql = 'SELECT * FROM (' . $this->assetTraceSelect() . ') trazabilidad WHERE 1=1';
        $args = [];
        $period = assetChoice(queryText($query,'period',10,'all'),['all','actual','nuevo','anterior'],'Etapa de seguimiento inválida.');
        if ($period === 'actual') {
            $sql .= " AND tipo<>'LEGADO' AND capturado_en>=?";
            $args[] = ASSET_TRACKING_STARTED_UTC;
        } else {
            $sql .= ' AND (' . $this->assetPeriodCondition($period,'periodo') . ')';
        }
        $evidence = assetChoice(queryText($query,'evidence',8,'all'),['all','missing'],'Filtro de evidencia inválido.');
        if ($evidence === 'missing') { $sql .= " AND fuente='movimiento' AND NULLIF(TRIM(evidencia),'') IS NULL"; }
        $equipmentId = queryText($query,'equipmentId',20);
        if ($equipmentId !== '') {
            $sql .= " AND ((origen='equipo' AND activo_id=?) OR equipo_vinculado=?)";
            $id = EntityId::parse($equipmentId)->value;
            array_push($args,$id,$id);
        }
        $catalogId = queryText($query,'catalogId',20);
        if ($catalogId !== '') {
            $sql .= " AND origen='catalogo' AND activo_id=?";
            $args[] = EntityId::parse($catalogId)->value;
        }
        $from = queryText($query,'from',10);
        $to = queryText($query,'to',10);
        if ($from !== '' && $to !== '' && $from > $to) { throw new HttpFailure(400,'La fecha inicial debe ser anterior o igual a la final.'); }
        if ($from !== '') { $sql .= ' AND fecha>=?'; $args[] = assetDate($from); }
        if ($to !== '') { $sql .= ' AND fecha<=?'; $args[] = assetDate($to); }
        if ($type !== 'all') { $sql .= ' AND tipo=?'; $args[]=$type; }
        if ($search !== '') {
            $sql .= " AND (CAST(activo_id AS CHAR)=? OR nombre LIKE ? ESCAPE '=' OR anterior LIKE ? ESCAPE '='
                OR actual LIKE ? ESCAPE '=' OR detalle LIKE ? ESCAPE '=' OR evidencia LIKE ? ESCAPE '=' OR nominas LIKE ? ESCAPE '=')";
            array_push($args,$search,...array_fill(0,6,searchLike($search)));
        }
        if ($user !== '') {
            $sql .= " AND (CONVERT(actor USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR anterior LIKE ? ESCAPE '=' OR actual LIKE ? ESCAPE '=' OR nominas LIKE ? ESCAPE '=')";
            array_push($args,...array_fill(0,4,searchLike($user)));
        }
        if ($serial !== '') {
            $sql .= " AND (CONVERT(serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR CONVERT(imeis USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')";
            array_push($args,searchLike($serial),searchLike($serial));
        }
        if ($area !== '') {
            $sql .= " AND (area_anterior LIKE ? ESCAPE '=' OR area_nueva LIKE ? ESCAPE '=' OR area_actual LIKE ? ESCAPE '=')";
            array_push($args,...array_fill(0,3,searchLike($area)));
        }
        foreach (['users'=>['actor','anterior','actual'], 'serials'=>['serie','imeis'],
            'areas'=>['area_anterior','area_nueva','area_actual']] as $field=>$columns) {
            $raw = queryText($query,$field,6000,'[]');
            try { $choices = json_decode($raw,true,8,JSON_THROW_ON_ERROR); }
            catch (\JsonException) { throw new HttpFailure(400,'Selección de filtros inválida.'); }
            if (!is_array($choices) || !array_is_list($choices) || count($choices)>10) {
                throw new HttpFailure(400,'Selecciona hasta 10 valores por filtro.');
            }
            $conditions=[];
            foreach ($choices as $choice) {
                $choice=dataText($choice,180);
                if ($field === 'users' && preg_match('/^nomina:([0-9]{1,24})$/D',$choice,$match)) {
                    $conditions[]='FIND_IN_SET(?,nominas)>0';
                    $args[]=$match[1];
                    continue;
                }
                foreach ($columns as $column) {
                    if ($column === 'imeis') {
                        $conditions[]="FIND_IN_SET(?,REPLACE(imeis,' ',''))>0";
                    } else {
                        $conditions[]="CONVERT($column USING utf8mb4) COLLATE utf8mb4_unicode_ci = ?";
                    }
                    $args[]=$choice;
                }
            }
            if ($conditions !== []) { $sql .= ' AND ('.implode(' OR ',$conditions).')'; }
        }
        $sort = $order === 'oldest' ? ' ASC' : ' DESC';
        $dateOrder = $period === 'actual' ? 'capturado_en' : 'fecha';
        $orderBy = ' ORDER BY '.$dateOrder.$sort.',registrado'.$sort.',fuente,id'.$sort;
        $map = fn(array $row): array => $this->assetTraceRecord($row);
        if (!$export) { return $this->registryPage($sql,$args,$orderBy,queryPage($query),$map); }
        $rows = $this->query($sql.$orderBy.' LIMIT 10001',$args)->fetchAll();
        if (count($rows) > 10000) { throw new HttpFailure(409,'Acota los filtros para exportar hasta 10,000 movimientos.'); }
        return ['items'=>array_map($map,$rows),'total'=>count($rows),'page'=>1,'pageSize'=>10000];
    }

    private function assetTraceOptionSources(): array
    {
        return [
            'users'=>['responsables'=>'nombre','usuarios'=>'nombre_usuario','activos_movimientos'=>'custodio'],
            'serials'=>['equipos'=>'CONVERT(numero_serie USING utf8mb4)','equipo_imeis'=>'CONVERT(imei USING utf8mb4)'],
            'areas'=>['areas'=>'nombre','activos_control'=>'departamento'],
        ];
    }

    public function assetTraceOptions(): array
    {
        $this->requireAssetSchema();
        $result=[];
        foreach ($this->assetTraceOptionSources() as $key=>$sources) {
            $selects=[];
            foreach ($sources as $table=>$column) {
                $selects[]="SELECT $column AS valor FROM $table WHERE $column IS NOT NULL";
            }
            $query=implode(' UNION ',$selects);
            $rows=$this->query("SELECT valor FROM ($query) opciones WHERE valor IS NOT NULL AND valor<>'' ORDER BY valor LIMIT 5001")->fetchAll(\PDO::FETCH_COLUMN);
            $result[$key]=['items'=>array_slice($rows,0,5000),'truncated'=>count($rows)>5000];
        }
        if ($this->hasIdentitySchema()) {
            $people = $this->query('SELECT nombre AS name,numero_nomina AS payroll FROM responsables
                WHERE numero_nomina IS NOT NULL ORDER BY nombre,numero_nomina LIMIT 5001')->fetchAll();
            $result['users']['payrolls'] = array_slice($people,0,5000);
            $result['users']['truncated'] = $result['users']['truncated'] || count($people)>5000;
        }
        return $result;
    }

    public function assetTraceOptionSearch(string $group, string $search): array
    {
        $this->requireAssetSchema();
        $sources=$this->assetTraceOptionSources()[$group] ?? throw new HttpFailure(400,'Lista de trazabilidad inválida.');
        $pattern=searchLike($search);
        $selects=[];
        $params=[];
        foreach ($sources as $table=>$column) {
            $select="SELECT $column AS valor,NULL AS nomina FROM $table WHERE $column<>''";
            if ($search !== '') {
                $select.=" AND $column LIKE ? ESCAPE '='";
                $params[]=$pattern;
            }
            $selects[]=$select;
        }
        if ($group === 'users' && $this->hasIdentitySchema()) {
            $payroll=$this->responsiblePayroll('r');
            $select="SELECT r.nombre AS valor,$payroll AS nomina FROM responsables r WHERE r.numero_nomina IS NOT NULL";
            if ($search !== '') {
                $select.=" AND (r.nombre LIKE ? ESCAPE '=' OR $payroll LIKE ? ESCAPE '=')";
                array_push($params,$pattern,$pattern);
            }
            $selects[]=$select;
        }
        $order='valor,nomina';
        if ($search !== '') {
            $order='(IFNULL(nomina,\'\')=?) DESC,(valor=?) DESC,'.$order;
            array_push($params,$search,$search);
        }
        $union=implode(' UNION ',$selects);
        $rows=$this->query("SELECT valor,nomina FROM ($union) opciones ORDER BY $order LIMIT 31",$params)->fetchAll();
        $result=['items'=>[],'payrolls'=>[],'truncated'=>count($rows)>30];
        foreach (array_slice($rows,0,30) as $row) {
            if ($row['nomina'] === null) { $result['items'][]=$row['valor']; }
            else { $result['payrolls'][]=['name'=>$row['valor'],'payroll'=>$row['nomina']]; }
        }
        return $result;
    }

    private function assetTraceForReport(int $limit): array
    {
        $rows = $this->query('SELECT * FROM ('.$this->assetTraceSelect().') trazabilidad
            ORDER BY fecha DESC,registrado DESC,fuente,id DESC LIMIT '.($limit+1))->fetchAll();
        if (count($rows) > $limit) { throw new HttpFailure(409,'El informe completo excede el límite de movimientos.'); }
        return array_map(fn(array $row): array => $this->assetTraceRecord($row),$rows);
    }
}
