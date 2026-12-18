<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Consultas de licencias: listado, ficha, periodos, asignaciones, destinos posibles y datos del reporte. */
trait QueriesLicenses
{
    private function completeLicensePeriod(string $p, string $l): string
    {
        return "$p.inicio IS NOT NULL AND ($p.regimen='PERPETUA' OR ($p.regimen='TEMPORAL' AND $p.fin IS NOT NULL))
            AND $p.referencia IS NOT NULL AND (($l.modalidad='SITIO' AND $l.cobertura IS NOT NULL)
                OR ($l.modalidad IN ('PERSONA','EQUIPO') AND $p.cupos IS NOT NULL))";
    }

    private function licenseOverview(): string
    {
        $today = licenseToday();
        $complete = $this->completeLicensePeriod('p','l');
        return "SELECT c.id,c.codigo,c.nombre,c.propietario,c.custodio,c.departamento,c.clasificacion,c.descripcion,c.estado AS lifecycle,
                c.etapa_seguimiento,c.creado_en AS registered,c.actualizado_en AS version,
                l.edicion,l.modalidad,l.gestor_id,l.area_id,l.cobertura,r.nombre AS gestor,a.nombre AS area,
                p.id AS periodo_id,p.regimen,p.inicio,p.fin,p.cupos,p.proveedor,p.referencia,
                (SELECT COUNT(*) FROM licencia_asignaciones AS s WHERE s.licencia_id=c.id AND s.vigente=1) AS asignados,
                (SELECT JSON_ARRAYAGG(COALESCE(persona.nombre,s.destino) ORDER BY s.id LIMIT 3)
                    FROM licencia_asignaciones s LEFT JOIN responsables persona ON persona.id=s.responsable_id
                    WHERE s.licencia_id=c.id AND s.vigente=1) AS titulares,
                (SELECT MIN(f.cupos) FROM licencia_periodos f WHERE f.licencia_id=c.id AND f.inicio>'$today') AS cupos_programados,
                (SELECT MIN(f.inicio) FROM licencia_periodos f WHERE f.licencia_id=c.id AND f.inicio>'$today'
                    AND f.inicio>p.inicio) AS renovacion_programada,
                CASE WHEN c.estado='BAJA' THEN 'CERRADA'
                     WHEN p.fin<'$today' THEN 'VENCIDA'
                     WHEN NOT COALESCE(($complete),0) THEN 'PENDIENTE'
                     WHEN p.inicio>'$today' THEN 'PROGRAMADA'
                     WHEN p.fin<=DATE_ADD('$today',INTERVAL 90 DAY) THEN 'POR_VENCER'
                     ELSE 'VIGENTE' END AS vigencia
            FROM licencias l JOIN activos_control c ON c.id=l.activo_id
            LEFT JOIN responsables r ON r.id=l.gestor_id LEFT JOIN areas a ON a.id=l.area_id
            LEFT JOIN licencia_periodos p ON p.id=(
                SELECT t.id FROM licencia_periodos t WHERE t.licencia_id=l.activo_id ORDER BY
                    CASE WHEN t.inicio<='$today' AND (t.fin IS NULL OR t.fin>='$today') THEN 0
                         WHEN t.fin<'$today' THEN 1 WHEN t.inicio>'$today' THEN 2 ELSE 3 END,
                    CASE WHEN t.inicio>'$today' THEN t.inicio END ASC,t.inicio DESC,t.id DESC LIMIT 1)";
    }

    private function licenseRecord(array $row): array
    {
        $seats = $row['modalidad'] === 'SITIO' || $row['cupos'] === null ? null : (int)$row['cupos'];
        $usage = (int)$row['asignados'];
        $scheduled = $row['cupos_programados'] === null ? null : (int)$row['cupos_programados'];
        $active = in_array($row['vigencia'],['VIGENTE','POR_VENCER'],true);
        return [
            'id'=>(string)$row['id'],'code'=>$row['codigo'],'name'=>$row['nombre'],'edition'=>$row['edicion'],
            'mode'=>$row['modalidad'],'status'=>$row['vigencia'],'managerId'=>$row['gestor_id'] === null ? null : (string)$row['gestor_id'],
            'manager'=>$row['gestor'] ?? $row['custodio'],'areaId'=>$row['area_id'] === null ? null : (string)$row['area_id'],
            'area'=>$row['area'] ?? $row['departamento'],
            'coverage'=>$row['cobertura'],'owner'=>$row['propietario'],'classification'=>$row['clasificacion'],'notes'=>$row['descripcion'],
            'periodId'=>$row['periodo_id'] === null ? null : (string)$row['periodo_id'],'term'=>$row['regimen'],
            'start'=>$row['inicio'],'end'=>$row['fin'],'provider'=>$row['proveedor'],'reference'=>$row['referencia'],
            'scheduledRenewal'=>$row['renovacion_programada'],'supportsInstallations'=>$this->hasLicenseInstallationSchema(),
            'seats'=>$seats,'assigned'=>$usage,'scheduledSeats'=>$scheduled,
            'holders'=>json_decode($row['titulares'] ?? '[]',true,8,JSON_THROW_ON_ERROR),
            'available'=>$seats === null ? null : ($active ? max(0,min($seats,$scheduled ?? $seats)-$usage) : 0),
            'followup'=>$row['etapa_seguimiento'] === 'NUEVO' ? 'nuevo' : 'anterior','registered'=>$row['registered'],'version'=>$row['version'],
        ];
    }

    private function licenseWhere(array $query): array
    {
        $sql = 'SELECT * FROM ('.$this->licenseOverview().') software WHERE 1=1';
        $args = [];
        $period = assetChoice(queryText($query,'period',10,'all'),['all','actual','nuevo','anterior'],'Etapa inválida.');
        if ($period !== 'all') {
            $sql .= $period === 'anterior' ? " AND etapa_seguimiento='ANTERIOR'" : " AND etapa_seguimiento='NUEVO'";
            if ($period === 'actual') { $sql .= ' AND registered>=?'; $args[] = ASSET_TRACKING_STARTED_UTC; }
        }
        if (isset($query['equipmentId'])) {
            $equipment = EntityId::parse($query['equipmentId'])->value;
            $linked = '';
            $args[] = $equipment;
            if ($this->hasLicenseInstallationSchema()) {
                $linked = ' OR EXISTS (SELECT 1 FROM licencia_instalaciones i WHERE i.asignacion_id=s.id AND i.equipo_id=?)';
                $args[] = $equipment;
            }
            $sql .= " AND EXISTS (SELECT 1 FROM licencia_asignaciones s WHERE s.licencia_id=software.id AND s.vigente=1
                AND (s.equipo_id=?$linked))";
        }
        $search = queryText($query,'q');
        if ($search !== '') {
            $managerPayroll = $this->responsiblePayroll('manager');
            $personMatch = $this->responsibleMatches('rp');
            $equipmentPayroll = $this->responsiblePayroll('assigned');
            $account = $this->hasLicenseInstallationSchema() ? " OR s.cuenta LIKE ? ESCAPE '='" : '';
            $sql .= " AND (CONVERT(codigo USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR nombre LIKE ? ESCAPE '=' OR edicion LIKE ? ESCAPE '=' OR gestor LIKE ? ESCAPE '='
                OR custodio LIKE ? ESCAPE '=' OR proveedor LIKE ? ESCAPE '=' OR area LIKE ? ESCAPE '=' OR referencia LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM responsables manager WHERE manager.id=software.gestor_id AND $managerPayroll LIKE ? ESCAPE '=')
                OR EXISTS (SELECT 1 FROM licencia_asignaciones s LEFT JOIN responsables rp ON rp.id=s.responsable_id
                    WHERE s.licencia_id=software.id AND s.vigente=1 AND
                        (s.destino LIKE ? ESCAPE '=' OR $personMatch$account OR EXISTS (SELECT 1 FROM asignaciones a
                            JOIN responsables assigned ON assigned.id=a.responsable_id WHERE a.equipo_id=s.equipo_id
                            AND a.vigente=1 AND $equipmentPayroll LIKE ? ESCAPE '='))))";
            array_push($args,...array_fill(0,13+($account === '' ? 0 : 1),searchLike($search)));
        }
        return [$sql,$args];
    }

    public function licensePage(array $query): array
    {
        $this->requireLicenseSchema();
        queryFields($query,['q','status','period','equipmentId','page']);
        [$sql,$args] = $this->licenseWhere($query);
        $status = assetChoice(queryText($query,'status',12,'all'),['all','review',...LICENSE_STATES],'Filtro de vigencia inválido.');
        $overview = $this->query("SELECT vigencia,COUNT(*) AS total FROM ($sql) estados GROUP BY vigencia",$args)->fetchAll(\PDO::FETCH_KEY_PAIR);
        $counts = [];
        foreach (LICENSE_STATES as $key) { $counts[$key] = (int)($overview[$key] ?? 0); }
        if ($status === 'review') { $sql .= " AND vigencia IN ('VENCIDA','POR_VENCER')"; }
        elseif ($status !== 'all') { $sql .= ' AND vigencia=?'; $args[] = $status; }
        return $this->registryPage($sql,$args," ORDER BY FIELD(vigencia,'VENCIDA','POR_VENCER','PENDIENTE','VIGENTE','PROGRAMADA','CERRADA'),
            (fin IS NULL),fin,nombre,id",queryPage($query),fn(array $row): array => $this->licenseRecord($row)) + ['counts'=>$counts];
    }

    private function managedLicensePending(string $period): int
    {
        [$sql,$args] = $this->licenseWhere(['period'=>$period]);
        return (int)$this->query("SELECT COUNT(*) FROM ($sql) estados WHERE vigencia IN ('VENCIDA','POR_VENCER')",$args)->fetchColumn();
    }

    private function licenseRow(EntityId $id): array
    {
        $row = $this->query('SELECT * FROM ('.$this->licenseOverview().') software WHERE id=?',[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Licencia no encontrada.'); }
        return $row;
    }

    private function licensePeriods(EntityId $id): array
    {
        return $this->query('SELECT p.*,u.nombre_usuario AS actor FROM licencia_periodos p JOIN usuarios u ON u.id=p.creado_por
            WHERE p.licencia_id=? ORDER BY p.id DESC',[$id->value])->fetchAll();
    }

    private function licensePeriodRecord(array $row): array
    {
        return ['id'=>(string)$row['id'],'term'=>$row['regimen'],'start'=>$row['inicio'],'end'=>$row['fin'],
            'seats'=>$row['cupos'] === null ? null : (int)$row['cupos'],'provider'=>$row['proveedor'],'reference'=>$row['referencia'],
            'created'=>$row['creado_en'],'actor'=>$row['actor'] ?? null];
    }

    public function licenseDetail(EntityId $id): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(fn(): array => $this->licenseRecord($this->licenseRow($id)) + [
            'periods'=>array_map($this->licensePeriodRecord(...),$this->licensePeriods($id)),
        ]);
    }

    private function licenseAssignmentSelect(): string
    {
        $devices = $this->hasLicenseInstallationSchema() ? "(SELECT JSON_ARRAYAGG(
                JSON_OBJECT('id',CAST(dispositivo.id AS CHAR),'name',m.nombre,'detail',dispositivo.numero_serie) ORDER BY i.ranura)
                FROM licencia_instalaciones i JOIN equipos dispositivo ON dispositivo.id=i.equipo_id
                JOIN modelos m ON m.id=dispositivo.modelo_id WHERE i.asignacion_id=s.id)" : 'NULL';
        return "SELECT s.*,c.codigo,c.nombre,$devices AS instalaciones,
                COALESCE(p.nombre,s.destino) AS nombre_destino,
                IF(s.responsable_id IS NOT NULL,p.activo=1,
                    e.estado_operativo NOT IN ('BAJA','LEGADO_3') AND NOT (e.tipo='OTRO' AND e.estado_operativo='LEGADO_0')) AS destino_activo,
                u.nombre_usuario AS asignador,w.nombre_usuario AS liberador
            FROM licencia_asignaciones s JOIN activos_control c ON c.id=s.licencia_id
            LEFT JOIN responsables p ON p.id=s.responsable_id LEFT JOIN v_inventario_actual e ON e.id=s.equipo_id
            JOIN usuarios u ON u.id=s.asignada_por LEFT JOIN usuarios w ON w.id=s.liberada_por";
    }

    private function licenseAssignmentRecord(array $row): array
    {
        return ['id'=>(string)$row['id'],'licenseId'=>(string)$row['licencia_id'],'code'=>$row['codigo'],'name'=>$row['nombre'],
            'targetId'=>(string)($row['responsable_id'] ?? $row['equipo_id']),'targetMode'=>$row['responsable_id'] === null ? 'EQUIPO' : 'PERSONA',
            'target'=>$row['nombre_destino'],'targetActive'=>(bool)$row['destino_activo'],
            'assignedAt'=>$row['asignada_en'],'assignedBy'=>$row['asignador'],'assignReference'=>$row['referencia_asignacion'],
            'releasedAt'=>$row['liberada_en'],'releasedBy'=>$row['liberador'],'releaseReference'=>$row['referencia_liberacion'],
            'account'=>$row['cuenta'] ?? null,'installations'=>json_decode($row['instalaciones'] ?? '[]',true,8,JSON_THROW_ON_ERROR)];
    }

    public function licenseAssignments(EntityId $id, array $query): array
    {
        $this->requireLicenseSchema();
        queryFields($query,['state','page']);
        $this->licenseRow($id);
        $state = assetChoice(queryText($query,'state',12,'active'),['all','active','released'],'Filtro de asignaciones inválido.');
        $conditions = match ($state) { 'active'=>' AND s.vigente=1','released'=>' AND s.vigente IS NULL',default=>'' };
        return $this->registryPage($this->licenseAssignmentSelect().' WHERE s.licencia_id=?'.$conditions,[$id->value],
            ' ORDER BY s.asignada_en DESC,s.id DESC',queryPage($query),$this->licenseAssignmentRecord(...));
    }

    private function licenseTargetSelect(string $mode): string
    {
        $personPayroll = $this->responsiblePayroll('p');
        $assigneePayroll = $this->responsiblePayroll('r');
        return match ($mode) {
            'PERSONA'=>"SELECT p.id,p.nombre AS name,
                    CONCAT_WS(' · ',
                    (SELECT ar.nombre FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
                         WHERE a.responsable_id=p.id ORDER BY a.vigente DESC,a.id DESC LIMIT 1),
                    CONCAT('Nómina ',$personPayroll)) AS detail,NULL AS search_text
                FROM responsables p WHERE p.activo=1 AND p.tipo='PERSONA'",
            'EQUIPO'=>"SELECT v.id,v.modelo AS name,CONCAT_WS(' · ',v.tipo,COALESCE(v.numero_serie,
                    (SELECT GROUP_CONCAT(i.imei ORDER BY i.ranura SEPARATOR ', ') FROM equipo_imeis i WHERE i.equipo_id=v.id)),v.area) AS detail,
                    (SELECT GROUP_CONCAT($assigneePayroll SEPARATOR ' ') FROM asignaciones a
                        JOIN responsables r ON r.id=a.responsable_id WHERE a.equipo_id=v.id AND a.vigente=1) AS search_text
                FROM v_inventario_actual v WHERE v.estado_operativo NOT IN ('BAJA','LEGADO_3')
                    AND NOT (v.tipo='OTRO' AND v.estado_operativo='LEGADO_0')",
            'AREA'=>"SELECT id,nombre AS name,codigo AS detail,NULL AS search_text FROM areas WHERE activo=1",
        };
    }

    public function licenseTargets(array $query): array
    {
        $this->requireLicenseSchema();
        queryFields($query,['mode','q']);
        $mode = assetChoice(queryText($query,'mode',10),['PERSONA','EQUIPO','AREA'],'Destino inválido.');
        $search = queryText($query,'q');
        $args = [];
        $sql = 'SELECT * FROM ('.$this->licenseTargetSelect($mode).') destinos';
        if ($search !== '') {
            $sql .= " WHERE name LIKE ? ESCAPE '=' OR CONVERT(detail USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR search_text LIKE ? ESCAPE '='";
            $args = array_fill(0,3,searchLike($search));
        }
        return array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'name'=>$r['name'],'detail'=>$r['detail'],'searchText'=>$r['search_text']],
            $this->query($sql.' ORDER BY name,id LIMIT 40',$args)->fetchAll());
    }

    private function licenseReportData(int $limit): array
    {
        if (!$this->hasLicenseSchema()) { return []; }
        $licenses = $this->query($this->licenseOverview().' ORDER BY c.nombre,c.id LIMIT '.($limit+1))->fetchAll();
        $assignments = $this->query($this->licenseAssignmentSelect().' ORDER BY c.nombre,s.id LIMIT '.($limit+1))->fetchAll();
        $periods = $this->query('SELECT p.*,c.codigo,c.nombre,u.nombre_usuario AS actor FROM licencia_periodos p
            JOIN activos_control c ON c.id=p.licencia_id JOIN usuarios u ON u.id=p.creado_por
            ORDER BY c.nombre,p.id LIMIT '.($limit+1))->fetchAll();
        if (max(count($licenses),count($assignments),count($periods)) > $limit) {
            throw new HttpFailure(409,'El informe de licencias supera el límite de 10,000 registros.');
        }
        return ['licenses'=>array_map($this->licenseRecord(...),$licenses),
            'licenseAssignments'=>array_map($this->licenseAssignmentRecord(...),$assignments),
            'licensePeriods'=>array_map(fn(array $p): array => $this->licensePeriodRecord($p)+['code'=>$p['codigo'],'name'=>$p['nombre']],$periods)];
    }
}
