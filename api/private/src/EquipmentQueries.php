<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

/** Consultas de equipos: ficha, listado paginado, opciones del formulario, responsables y tablero. */
trait QueriesEquipment
{
    private function responsiblePayroll(string $alias): string
    {
        return $this->hasIdentitySchema() ? "CONVERT($alias.numero_nomina USING utf8mb4) COLLATE utf8mb4_unicode_ci" : 'NULL';
    }

    private function responsibleMatches(string $alias): string
    {
        return "($alias.nombre LIKE ? ESCAPE '=' OR ".$this->responsiblePayroll($alias)." LIKE ? ESCAPE '=')";
    }

    private function equipmentSelect(): string
    {
        $payroll = $this->hasIdentitySchema() ? ", 'payroll',rx.numero_nomina" : '';
        return "SELECT e.*, t.codigo AS tipo, m.nombre AS modelo, b.nombre AS marca, s.codigo AS estado_codigo, s.nombre AS estado_nombre,
            a.responsable_id, r.nombre AS responsable, a.area_id, ar.nombre AS area, a.ubicacion_id, u.nombre AS ubicacion,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('assignmentId',CAST(ax.id AS CHAR),'id',CAST(rx.id AS CHAR),'name',rx.nombre,'type',rx.tipo,'area',ax_area.nombre$payroll) ORDER BY ax.id)
                FROM asignaciones ax JOIN responsables rx ON rx.id=ax.responsable_id JOIN areas ax_area ON ax_area.id=ax.area_id
                WHERE ax.equipo_id=e.id AND ax.vigente=1) AS responsables,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('value', i.imei, 'slot', i.ranura) ORDER BY i.ranura) FROM equipo_imeis i WHERE i.equipo_id=e.id) AS imeis,
            (SELECT l.numero_e164 FROM equipo_lineas el JOIN lineas_telefonicas l ON l.id=el.linea_id WHERE el.equipo_id=e.id AND el.vigente=1 AND el.ranura=1 LIMIT 1) AS linea,
            (SELECT ev.despues FROM auditoria_eventos ev WHERE ev.equipo_id=e.id AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1) AS entrega_almacen,
            p.equipo_padre_id AS padre_id, padre.codigo_inventario AS padre_codigo,
            (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', CAST(h.id AS CHAR), 'code', h.codigo_inventario, 'model', hm.nombre))
                FROM equipo_componentes c JOIN equipos h ON h.id=c.equipo_hijo_id JOIN modelos hm ON hm.id=h.modelo_id WHERE c.equipo_padre_id=e.id AND c.vigente=1) AS componentes
            FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN marcas b ON b.id=m.marca_id
            JOIN estados_equipo s ON s.id=e.estado_id LEFT JOIN asignaciones a ON a.id=(
                SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1 ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
            LEFT JOIN responsables r ON r.id=a.responsable_id LEFT JOIN areas ar ON ar.id=a.area_id LEFT JOIN ubicaciones u ON u.id=a.ubicacion_id
            LEFT JOIN equipo_componentes p ON p.equipo_hijo_id=e.id AND p.vigente=1 LEFT JOIN equipos padre ON padre.id=p.equipo_padre_id";
    }

    public function equipment(EntityId $id): EquipmentRecord
    {
        $r = $this->query($this->equipmentSelect().' WHERE e.id = ?', [$id->value])->fetch();
        if (!$r) { throw new HttpFailure(404, 'Equipo no encontrado.'); }
        return EquipmentRecord::fromRow($r);
    }

    private function availableEquipmentCondition(): string
    {
        return "s.codigo IN ('OPERATIVO','ALMACEN','LEGADO_1') AND a.responsable_id IS NULL";
    }

    private function maintenanceEquipmentCondition(): string
    {
        return "s.codigo IN ('MANTENIMIENTO','LEGADO_2')";
    }

    public function equipmentPage(array $query): array
    {
        queryFields($query, ['id','q','type','stateId','available','review','page']);
        $search = queryText($query,'q'); $type = queryText($query,'type',20,'all'); $state = queryText($query,'stateId',20,'all'); $page = queryPage($query);
        $where = ' WHERE 1=1'; $values = [];
        if (isset($query['id'])) { $where .= ' AND e.id=?'; $values[] = EntityId::parse($query['id'])->value; }
        if (assetChoice(queryText($query,'available',1,'0'),['0','1'],'Filtro de disponibilidad inválido.') === '1') {
            $where .= ' AND '.$this->availableEquipmentCondition();
        }
        if (assetChoice(queryText($query,'review',1,'0'),['0','1'],'Filtro de mantenimiento inválido.') === '1') {
            $where .= ' AND '.$this->maintenanceEquipmentCondition();
        }
        if ($type !== 'all') { if (EquipmentType::tryFrom($type) === null) { throw new HttpFailure(400, 'Tipo inválido.'); } $where .= ' AND t.codigo=?'; $values[]=$type; }
        if ($state !== 'all') { $where.=' AND e.estado_id=?'; $values[]=EntityId::parse($state)->value; }
        if ($search !== '') {
            $personMatch = $this->responsibleMatches('sr');
            $returnerPayroll = $this->responsiblePayroll('entrega');
            $lastDelivery = "(SELECT ev.despues FROM auditoria_eventos ev WHERE ev.equipo_id=e.id
                AND ev.accion='ENTREGA_ALMACEN_REGISTRADA' ORDER BY ev.id DESC LIMIT 1)";
            $where.=" AND (CAST(e.id AS CHAR) = ? OR CONVERT(e.codigo_inventario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR CONVERT(e.numero_serie USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR e.nombre_equipo LIKE ? ESCAPE '=' OR m.nombre LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM asignaciones sa JOIN responsables sr ON sr.id=sa.responsable_id
                    WHERE sa.equipo_id=e.id AND sa.vigente=1 AND $personMatch)
                OR ar.nombre LIKE ? ESCAPE '=' OR u.nombre LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM equipo_imeis si WHERE si.equipo_id=e.id
                    AND CONVERT(si.imei USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')
                OR EXISTS (SELECT 1 FROM equipo_lineas sl JOIN lineas_telefonicas ln ON ln.id=sl.linea_id
                    WHERE sl.equipo_id=e.id AND sl.vigente=1
                    AND CONVERT(ln.numero_e164 USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '=')
                OR (s.codigo='ALMACEN' AND (CONVERT(JSON_VALUE($lastDelivery,'$.name') USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                    OR EXISTS (SELECT 1 FROM responsables entrega WHERE entrega.id=JSON_VALUE($lastDelivery,'$.responsibleId')
                        AND $returnerPayroll LIKE ? ESCAPE '='))))";
            $values[]=$search;
            array_push($values, ...array_fill(0,12,searchLike($search)));
        }
        $select = $this->equipmentSelect().$where;
        $total = (int)$this->query('SELECT COUNT(*) FROM ('.$select.') matches_equipment', $values)->fetchColumn();
        // Compare IDs as text so BIGINTs remain exact and nonnumeric searches are never coerced.
        $order=$search===''?' ORDER BY e.id DESC':' ORDER BY (CAST(e.id AS CHAR) = ?) DESC,e.id DESC';
        $rowValues=$search===''?$values:array_merge($values,[$search]);
        $rows = $this->query($select.$order.' LIMIT 20 OFFSET '.(($page-1)*20),$rowValues)->fetchAll();
        return ['items'=>array_map([EquipmentRecord::class,'fromRow'],$rows),'total'=>$total,'page'=>$page,'pageSize'=>20];
    }

    public function equipmentOptions(?EquipmentType $type = null): array
    {
        $catalogs = $this->equipmentCatalogs($type);
        $states = array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo'],'name'=>$r['nombre']], $this->query('SELECT id,codigo,nombre FROM estados_equipo ORDER BY nombre')->fetchAll());
        $responsibles = $type === null ? $this->equipmentResponsibles() : [];
        $parents = $type === null || $type === EquipmentType::Other
            ? array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'code'=>$r['codigo_inventario'],'model'=>$r['modelo'],'serial'=>$r['numero_serie']], $this->query("SELECT e.id,e.codigo_inventario,e.numero_serie,m.nombre AS modelo FROM equipos e JOIN modelos m ON m.id=e.modelo_id JOIN tipos_equipo t ON t.id=m.tipo_equipo_id JOIN estados_equipo s ON s.id=e.estado_id WHERE t.codigo IN ('LAPTOP','PC') AND s.codigo<>'BAJA' ORDER BY m.nombre,e.numero_serie,e.id")->fetchAll())
            : [];
        return ['catalogs'=>$catalogs,'states'=>$states,'responsibles'=>$responsibles,'parents'=>$parents,
            'purchaseIntake'=>$this->hasEquipmentPurchaseSchema()];
    }

    public function equipmentResponsibles(?string $search = null, ?EntityId $id = null): array
    {
        $payroll = $this->responsiblePayroll('r');
        $people = "SELECT r.id,r.nombre,r.tipo,$payroll AS nomina FROM responsables r WHERE r.activo=1";
        $params = [];
        if ($id !== null) {
            $people .= ' AND r.id=?';
            $params[] = $id->value;
        } elseif ($search !== null) {
            $order = 'r.nombre,r.id';
            if ($search !== '') {
                $pattern = searchLike($search);
                $people .= " AND (r.nombre LIKE ? ESCAPE '=' OR $payroll LIKE ? ESCAPE '=')";
                $params = [$pattern,$pattern,$search,$search];
                $order = "($payroll=?) DESC,(r.nombre=?) DESC,".$order;
            }
            $people .= ' ORDER BY '.$order.' LIMIT 30';
        }
        $rows = $this->query("SELECT r.id,r.nombre,r.tipo,r.nomina,
            (SELECT MAX(ar.nombre) FROM asignaciones a JOIN areas ar ON ar.id=a.area_id
                WHERE a.responsable_id=r.id AND a.vigente=1) AS area,
            (SELECT CONCAT_WS(' · ',mr.nombre,er.numero_serie) FROM asignaciones ax JOIN equipos er ON er.id=ax.equipo_id
                JOIN modelos mr ON mr.id=er.modelo_id WHERE ax.responsable_id=r.id ORDER BY ax.vigente DESC,ax.iniciada_en DESC LIMIT 1) AS equipo
            FROM ($people) r ORDER BY r.nombre,r.id",$params)->fetchAll();
        return array_map(static fn(array $r): array => ['id'=>(string)$r['id'],'name'=>$r['nombre'],'area'=>$r['area'],
            'equipment'=>$r['equipo'],'type'=>$r['tipo'],'payroll'=>$r['nomina']], $rows);
    }

    /**
     * Totales por tipo. `assigned` y `review` se traslapan: un equipo en mantenimiento puede conservar a su
     * responsable. `assignedReview` cuenta ese traslape para que quien consuma el resumen pueda repartir los
     * equipos en etapas que no se cuentan dos veces.
     */
    public function dashboard(): array
    {
        $counts = [];
        foreach (EquipmentType::cases() as $type) { $counts[$type->value]=['total'=>0,'assigned'=>0,'assignedReview'=>0,'available'=>0,'review'=>0,'retired'=>0]; }
        $available = $this->availableEquipmentCondition();
        $maintenance = $this->maintenanceEquipmentCondition();
        foreach ($this->query("SELECT t.codigo,COUNT(*) AS total,
                SUM(a.responsable_id IS NOT NULL) AS assigned,
                SUM(a.responsable_id IS NOT NULL AND $maintenance) AS assigned_review,
                SUM($available) AS available,
                SUM($maintenance) AS review,
                SUM(s.codigo='BAJA') AS retired
            FROM equipos e
            JOIN modelos m ON m.id=e.modelo_id
            JOIN tipos_equipo t ON t.id=m.tipo_equipo_id
            JOIN estados_equipo s ON s.id=e.estado_id
            LEFT JOIN asignaciones a ON a.id=(
                SELECT ax.id FROM asignaciones ax WHERE ax.equipo_id=e.id AND ax.vigente=1 ORDER BY ax.responsable_id IS NULL,ax.id LIMIT 1)
            GROUP BY t.codigo")->fetchAll() as $r) {
            $counts[$r['codigo']]=[
                'total'=>(int)$r['total'],'assigned'=>(int)$r['assigned'],'assignedReview'=>(int)$r['assigned_review'],'available'=>(int)$r['available'],
                'review'=>(int)$r['review'],'retired'=>(int)$r['retired'],
            ];
        }
        return ['types'=>$counts,'articles'=>(int)$this->query("SELECT COUNT(*) FROM articulos_conocimiento WHERE estado='PUBLICADO'")->fetchColumn(),
            'attention'=>$this->dashboardAttention()];
    }

    /** Pendientes que requieren acción. Cada cifra es null cuando el esquema que la sustenta aún no está aplicado. */
    private function dashboardAttention(): array
    {
        $attention = ['unsignedCustodies'=>null,'unsignedOverWeek'=>null,'licensesDue'=>null,'licensesExpired'=>null,
            'withoutPayroll'=>null,'agingEquipment'=>null,'openDepartures'=>null];
        if ($this->hasCustodyArchive()) {
            $signedByLink = $this->hasCustodyMailSchema() ? 'd.firmado_por_enlace_en IS NULL' : '1=1';
            $row = $this->query("SELECT COUNT(*) AS total,COALESCE(SUM(d.creado_en<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY)),0) AS old
                FROM resguardos d LEFT JOIN resguardos_firmados f ON f.resguardo_id=d.id
                WHERE f.id IS NULL AND $signedByLink
                AND EXISTS (SELECT 1 FROM resguardo_asignaciones l JOIN asignaciones x ON x.id=l.asignacion_id
                    WHERE l.resguardo_id=d.id AND x.vigente=1)")->fetch();
            $attention['unsignedCustodies'] = (int)$row['total'];
            $attention['unsignedOverWeek'] = (int)$row['old'];
        }
        if ($this->hasLicenseSchema()) {
            $states = $this->query("SELECT vigencia,COUNT(*) FROM (".$this->licenseOverview().") licencias GROUP BY vigencia")->fetchAll(\PDO::FETCH_KEY_PAIR);
            $attention['licensesDue'] = (int)($states['POR_VENCER'] ?? 0);
            $attention['licensesExpired'] = (int)($states['VENCIDA'] ?? 0);
        }
        if ((int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()
                AND TABLE_NAME IN ('activos_salidas','activos_salida_items')")->fetchColumn() === 2) {
            $attention['openDepartures'] = (int)$this->query('SELECT COUNT(*) FROM activos_salidas WHERE cerrado_en IS NULL')->fetchColumn();
        }
        if ($this->hasIdentitySchema()) {
            $attention['withoutPayroll'] = (int)$this->query("SELECT COUNT(DISTINCT r.id) FROM asignaciones a
                JOIN responsables r ON r.id=a.responsable_id AND r.activo=1 AND r.tipo='PERSONA' AND r.numero_nomina IS NULL
                JOIN equipos e ON e.id=a.equipo_id JOIN estados_equipo s ON s.id=e.estado_id
                WHERE a.vigente=1 AND s.codigo NOT IN ('BAJA','LEGADO_3')")->fetchColumn();
        }
        if ($this->hasEquipmentPurchaseSchema()) {
            $attention['agingEquipment'] = (int)$this->query("SELECT COUNT(*) FROM equipos e JOIN estados_equipo s ON s.id=e.estado_id
                WHERE e.fecha_compra IS NOT NULL AND e.fecha_compra<=DATE_SUB(UTC_DATE(),INTERVAL 4 YEAR)
                AND s.codigo NOT IN ('BAJA','LEGADO_3')")->fetchColumn();
        }
        return $attention;
    }
}
