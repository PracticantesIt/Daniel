<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }

interface HistoryRepository
{
    public function historyPage(array $query, bool $admin): array;
    public function historyEvent(EntityId $id, bool $admin): array;
}
function publicAudit(mixed $value, int $depth = 0): mixed
{
    if ($depth>20) { return '[Contenido anidado]'; }
    if (is_int($value) && ($value>9007199254740991 || $value < -9007199254740991)) { return (string)$value; }
    if (is_array($value)) {
        $safe=[];
        foreach ($value as $key=>$item) {
            if (is_string($key) && preg_match('/password|contrase|token|secret|credential/i',$key) && $key!=='credentialChange') { $safe[$key]='[Protegido]'; }
            else { $safe[$key]=publicAudit($item,$depth+1); }
        }
        return $safe;
    }
    if (is_string($value) && str_contains($value,'$argon2')) { return '[Protegido]'; }
    return $value;
}
trait ReadsHistory
{
    private function historyVisibility(bool $admin): string
    {
        return $admin?'1=1':"a.entidad IN ('equipos','asignaciones','modelos','marcas','areas','ubicaciones','articulos_conocimiento','categorias_conocimiento','bitacora_legacy','precios_modelo','resguardos','activos_control','activos_apoyos','activos_movimientos')";
    }
    private function historySelect(): string
    {
        return "SELECT a.id,a.actor_usuario_id,a.equipo_id,a.accion,a.entidad,a.entidad_id,a.motivo,a.ocurrido_en,u.nombre_usuario AS actor,
            e.codigo_inventario AS codigo_equipo,m.nombre AS modelo_equipo,
            CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.fechaOriginal') ELSE NULL END AS fecha_original,
            COALESCE(STR_TO_DATE(CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.fechaOriginal') END,'%Y-%m-%d %H:%i:%s.%f'),a.ocurrido_en) AS fecha_orden,
            CASE WHEN a.entidad='bitacora_legacy'
                THEN COALESCE(STR_TO_DATE(JSON_VALUE(a.despues,'$.fechaOriginal'),'%Y-%m-%d %H:%i:%s.%f'),a.ocurrido_en)
                ELSE CONVERT_TZ(a.ocurrido_en,'+00:00','".(new \DateTimeImmutable('now',new \DateTimeZone('America/Mexico_City')))->format('P')."') END AS fecha_local,
            CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.tipoOriginal') ELSE NULL END AS tipo_original,
            CASE WHEN a.entidad='bitacora_legacy' THEN JSON_VALUE(a.despues,'$.cuentaOriginal') ELSE NULL END AS cuenta_original
            FROM auditoria_eventos a LEFT JOIN usuarios u ON u.id=a.actor_usuario_id LEFT JOIN equipos e ON e.id=a.equipo_id
            LEFT JOIN modelos m ON m.id=e.modelo_id";
    }
    private function historyRecord(array $r): array
    {
        return ['id'=>(string)$r['id'],'equipmentId'=>$r['equipo_id']===null?null:(string)$r['equipo_id'],'equipmentCode'=>$r['codigo_equipo'],'equipmentModel'=>$r['modelo_equipo'],
            'actor'=>$r['actor']??$r['cuenta_original'],'action'=>$r['tipo_original']??$r['accion'],'entity'=>$r['entidad'],'entityId'=>$r['entidad_id'],
            'reason'=>$r['motivo'],'occurredAt'=>$r['ocurrido_en'],'originalDate'=>$r['fecha_original']];
    }
    public function historyPage(array $query, bool $admin): array
    {
        queryFields($query,['q','entity','equipmentId','from','to','page','export']);
        $export=assetChoice(queryText($query,'export',1,'0'),['0','1'],'Formato de histórico inválido.')==='1';
        $search=queryText($query,'q'); $entity=queryText($query,'entity',40,'all'); $equipment=queryText($query,'equipmentId',20);
        $from=queryText($query,'from',10); $to=queryText($query,'to',10); $page=queryPage($query);
        foreach ([$from,$to] as $date) {
            if ($date!=='' && (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$date,$m) || !checkdate((int)$m[2],(int)$m[3],(int)$m[1]))) { throw new HttpFailure(400,'Fecha inválida.'); }
        }
        if ($from!=='' && $to!=='' && $from>$to) { throw new HttpFailure(400,'La fecha inicial debe ser anterior a la final.'); }
        $where=' WHERE '.$this->historyVisibility($admin); $values=[];
        $entities=['equipos'=>['equipos','asignaciones'],'activos'=>['activos_control','activos_apoyos','activos_movimientos','activos_salidas','activos_salida_items','resguardos_firmados','activos_devoluciones'],'catalogos'=>['modelos','marcas','areas','ubicaciones'],'conocimiento'=>['articulos_conocimiento','categorias_conocimiento'],'usuarios'=>['usuarios'],'legacy'=>['bitacora_legacy']];
        if ($entity!=='all') {
            if (!isset($entities[$entity]) || $entity==='usuarios' && !$admin) { throw new HttpFailure(400,'Filtro no disponible.'); }
            $where.=' AND a.entidad IN ('.implode(',',array_fill(0,count($entities[$entity]),'?')).')'; array_push($values,...$entities[$entity]);
        }
        if ($equipment!=='') { $where.=' AND a.equipo_id=?'; $values[]=EntityId::parse($equipment)->value; }
        if ($search!=='') {
            $personMatch = $this->responsibleMatches('persona');
            $actorPayroll = $this->responsiblePayroll('actor_persona');
            $where.=" AND (a.accion LIKE ? ESCAPE '=' OR a.motivo LIKE ? ESCAPE '=' OR CONVERT(u.nombre_usuario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR CONVERT(e.codigo_inventario USING utf8mb4) COLLATE utf8mb4_unicode_ci LIKE ? ESCAPE '='
                OR a.despues LIKE ? ESCAPE '=' OR a.antes LIKE ? ESCAPE '=' OR m.nombre LIKE ? ESCAPE '='
                OR EXISTS (SELECT 1 FROM asignaciones hx JOIN responsables persona ON persona.id=hx.responsable_id
                    WHERE hx.equipo_id=a.equipo_id AND $personMatch
                        AND hx.iniciada_en<=DATE_ADD(a.ocurrido_en,INTERVAL 1 MINUTE)
                        AND (hx.finalizada_en IS NULL OR a.ocurrido_en<=DATE_ADD(hx.finalizada_en,INTERVAL 1 MINUTE)))
                OR EXISTS (SELECT 1 FROM responsables actor_persona WHERE actor_persona.id=u.responsable_id
                    AND $actorPayroll LIKE ? ESCAPE '='))";
            array_push($values,...array_fill(0,10,searchLike($search)));
        }
        $select=$this->historySelect().$where;
        $outer=' WHERE 1=1';
        // Los días del filtro son los de la pantalla (Querétaro); los eventos se guardan en UTC.
        if ($from!=='') { $outer.=' AND h.fecha_local >= ?'; $values[]=$from.' 00:00:00'; }
        if ($to!=='') { $outer.=' AND h.fecha_local < DATE_ADD(?,INTERVAL 1 DAY)'; $values[]=$to.' 00:00:00'; }
        $total=(int)$this->query('SELECT COUNT(*) FROM ('.$select.') h'.$outer,$values)->fetchColumn();
        if ($export) {
            if ($total>10000) { throw new HttpFailure(409,'Acota los filtros para exportar hasta 10,000 eventos.'); }
            $rows=$this->query('SELECT * FROM ('.$select.') h'.$outer.' ORDER BY h.fecha_orden DESC,h.id DESC LIMIT 10000',$values)->fetchAll();
            return ['items'=>array_map(fn(array $r):array=>$this->historyRecord($r),$rows),'total'=>$total,'page'=>1,'pageSize'=>10000];
        }
        $rows=$this->query('SELECT * FROM ('.$select.') h'.$outer.' ORDER BY h.fecha_orden DESC,h.id DESC LIMIT 20 OFFSET '.(($page-1)*20),$values)->fetchAll();
        return ['items'=>array_map(fn(array $r):array=>$this->historyRecord($r),$rows),'total'=>$total,'page'=>$page,'pageSize'=>20];
    }
    public function historyEvent(EntityId $id, bool $admin): array
    {
        $row=$this->query($this->historySelect().' WHERE a.id=? AND '.$this->historyVisibility($admin),[$id->value])->fetch();
        if (!$row) { throw new HttpFailure(404,'Evento no encontrado.'); }
        $payload=$this->query('SELECT antes,despues FROM auditoria_eventos WHERE id=?',[$id->value])->fetch();
        return $this->historyRecord($row)+['before'=>$payload['antes']===null?null:publicAudit(json_decode($payload['antes'],true,64,JSON_THROW_ON_ERROR|JSON_BIGINT_AS_STRING)),
            'after'=>$payload['despues']===null?null:publicAudit(json_decode($payload['despues'],true,64,JSON_THROW_ON_ERROR|JSON_BIGINT_AS_STRING))];
    }
}
function handleHistory(string $method, string $path, array $query, HistoryRepository $repo, bool $admin): array
{
    if ($method==='GET' && $path==='/history') { return [200,$repo->historyPage($query,$admin)]; }
    if ($method==='GET' && preg_match('#^/history/([^/]+)$#D',$path,$m)) { return [200,$repo->historyEvent(new EntityId($m[1]),$admin)]; }
    throw new HttpFailure(405,'El histórico conserva los cambios y solo permite consultas.');
}
