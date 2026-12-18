<?php
declare(strict_types=1);
namespace Inventory;
if (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }
require_once __DIR__.'/LicenseInputs.php';
require_once __DIR__ . '/LicenseQueries.php';

interface LicenseRepository
{
    public function licensePage(array $query): array;
    public function licenseDetail(EntityId $id): array;
    public function licenseAssignments(EntityId $id, array $query): array;
    public function licenseTargets(array $query): array;
    public function saveLicense(UserId $actor, ?EntityId $id, array $input, string $requestId): array;
    public function assignLicense(UserId $actor, EntityId $id, EntityId $target, string $mode, string $reference, string $requestId, ?array $installation = null): array;
    public function updateLicenseInstallation(UserId $actor, EntityId $id, EntityId $assignment, string $version, array $installation, string $requestId): array;
    public function releaseLicense(UserId $actor, EntityId $id, EntityId $assignment, string $reference, string $requestId): array;
    public function renewLicense(UserId $actor, EntityId $id, string $version, array $period, string $requestId): array;
    public function closeLicense(UserId $actor, EntityId $id, string $version, string $reason, string $reference, string $requestId): array;
}

trait ManagesLicenses
{
    use QueriesLicenses;
    private bool $licenseSchemaReady = false;
    private ?bool $licenseInstallationSchema = null;

    private function hasLicenseInstallationSchema(): bool
    {
        return $this->licenseInstallationSchema ??= (bool)$this->query("SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='licencia_asignaciones' AND COLUMN_NAME='cuenta'
            AND EXISTS(SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='licencia_instalaciones')")->fetchColumn();
    }

    private function hasLicenseSchema(): bool
    {
        if ($this->licenseSchemaReady) { return true; }
        return $this->licenseSchemaReady = (int)$this->query("SELECT COUNT(*) FROM information_schema.TABLES
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('licencias','licencia_periodos','licencia_asignaciones')")->fetchColumn() === 3;
    }

    private function requireLicenseSchema(): void
    {
        if (!$this->hasLicenseSchema()) { throw new HttpFailure(503,'Aplica 017_flujo_licencias.sql para activar la gestión de licencias.'); }
    }

    private function lockLicense(UserId $actor, EntityId $id, ?string $version = null): array
    {
        $this->lockInventory();
        $this->lockEditor($actor);
        $row = $this->licenseRow($id);
        if ($row['lifecycle'] === 'BAJA') { throw new HttpFailure(409,'La licencia está cerrada.'); }
        if ($version !== null && $row['version'] !== $version) { throw new HttpFailure(409,'La licencia cambió. Vuelve a abrir la ficha.'); }
        return $row;
    }

    private function touchLicense(EntityId $id): void
    {
        $this->query('UPDATE activos_control SET actualizado_en=GREATEST(UTC_TIMESTAMP(6),DATE_ADD(actualizado_en,INTERVAL 1 MICROSECOND)) WHERE id=?',[$id->value]);
    }

    private function validateLicensePeriod(array $period, ?string $mode, int $assigned, ?string $coverage, bool $confirm): void
    {
        if ($mode === 'SITIO' && $period['seats'] !== null) { throw new HttpFailure(400,'Las licencias por sitio se controlan por cobertura.'); }
        $dates = $period['start'] !== null && ($period['term'] === 'PERPETUA' || ($period['term'] === 'TEMPORAL' && $period['end'] !== null));
        $capacity = $mode === 'SITIO' ? $coverage !== null : $mode !== null && $period['seats'] !== null;
        if (($confirm || $assigned > 0) && (!$dates || !$capacity || $period['reference'] === null)) {
            throw new HttpFailure(409,'Confirma vigencia, cupos o cobertura y referencia de compra.');
        }
        if ($period['seats'] !== null && $period['seats'] < $assigned) {
            throw new HttpFailure(409,'Libera los cupos que exceden la cantidad registrada antes de continuar.');
        }
    }

    private function writeLicensePeriod(UserId $actor, EntityId $id, array $period, ?string $existing = null): void
    {
        $values = [$period['term'],$period['start'],$period['end'],$period['seats'],$period['provider'],$period['reference']];
        if ($existing === null) {
            $this->query('INSERT INTO licencia_periodos (regimen,inicio,fin,cupos,proveedor,referencia,licencia_id,creado_por)
                VALUES (?,?,?,?,?,?,?,?)',[...$values,$id->value,$actor->value]);
        } else {
            $this->query('UPDATE licencia_periodos SET regimen=?,inicio=?,fin=?,cupos=?,proveedor=?,referencia=? WHERE id=?',
                [...$values,$existing]);
        }
    }

    public function saveLicense(UserId $actor, ?EntityId $id, array $input, string $requestId): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$input,$requestId): array {
            $before = $id === null ? null : $this->lockLicense($actor,$id,$input['version']);
            if ($id === null) { $this->lockInventory(); $this->lockEditor($actor); }
            $periods = $id === null ? [] : $this->licensePeriods($id);
            $latest = $periods[0] ?? null;
            $period = $input['period'];
            if ($before !== null && $before['modalidad'] !== null && $before['modalidad'] !== $input['mode']
                && (count($periods)>1 || $this->query('SELECT 1 FROM licencia_asignaciones WHERE licencia_id=? LIMIT 1',[$id->value])->fetchColumn())) {
                throw new HttpFailure(409,'La modalidad forma parte del historial de esta licencia.');
            }
            $this->validateLicensePeriod($period,$input['mode'],(int)($before['asignados'] ?? 0),$input['coverage'],count($periods)>1);
            if (isset($periods[1]) && ($period['start'] === null || $periods[1]['fin'] === null || $period['start'] <= $periods[1]['fin'])) {
                throw new HttpFailure(409,'El periodo debe iniciar después de la vigencia anterior.');
            }
            foreach (['managerId'=>'PERSONA','areaId'=>'AREA'] as $field=>$targetMode) {
                $column = $field === 'managerId' ? 'gestor_id' : 'area_id';
                if ($input[$field] !== null && (string)($before[$column] ?? '') !== $input[$field]
                    && !$this->query('SELECT 1 FROM ('.$this->licenseTargetSelect($targetMode).') t WHERE id=?',[$input[$field]])->fetchColumn()) {
                    throw new HttpFailure(400,'Selecciona un gestor o área del catálogo activo.');
                }
            }
            $code = $input['code'];
            if ($this->query('SELECT 1 FROM equipos WHERE codigo_inventario=? UNION ALL
                SELECT 1 FROM activos_control WHERE codigo=? AND id<>? LIMIT 1',[$code,$code,$id?->value ?? '0'])->fetchColumn()) {
                throw new HttpFailure(409,'El código ya corresponde a otro activo.');
            }
            $manager = $input['managerId'] === null
                ? (($before['gestor_id'] ?? null) === null ? ($before['custodio'] ?? null) : null)
                : $this->query('SELECT nombre FROM responsables WHERE id=?',[$input['managerId']])->fetchColumn();
            $area = $input['areaId'] === null
                ? (($before['area_id'] ?? null) === null ? ($before['departamento'] ?? null) : null)
                : $this->query('SELECT nombre FROM areas WHERE id=?',[$input['areaId']])->fetchColumn();
            $data = [$code,$input['name'],$input['owner'],$manager,$area,$input['classification'],$input['notes']];
            $fields = [$input['edition'],$input['mode'],$input['managerId'],$input['areaId'],$input['coverage']];
            if ($id === null) {
                $this->query("INSERT INTO activos_control (codigo,nombre,propietario,custodio,departamento,clasificacion,descripcion,categoria,etapa_seguimiento,creado_por)
                    VALUES (?,?,?,?,?,?,?,'SOFTWARE','NUEVO',?)",[...$data,$actor->value]);
                $id = new EntityId($this->connection()->lastInsertId());
                $this->query('INSERT INTO licencias (edicion,modalidad,gestor_id,area_id,cobertura,activo_id) VALUES (?,?,?,?,?,?)',[...$fields,$id->value]);
            } else {
                $this->query('UPDATE activos_control SET codigo=?,nombre=?,propietario=?,custodio=?,departamento=?,clasificacion=?,descripcion=? WHERE id=?',
                    [...$data,$id->value]);
                $this->query('UPDATE licencias SET edicion=?,modalidad=?,gestor_id=?,area_id=?,cobertura=? WHERE activo_id=?',[...$fields,$id->value]);
                $this->touchLicense($id);
            }
            $this->writeLicensePeriod($actor,$id,$period,$latest ? (string)$latest['id'] : null);
            $saved = $this->licenseRecord($this->licenseRow($id));
            $this->changeAudit($before === null ? 'ACTIVO_CREADO' : 'ACTIVO_ACTUALIZADO','activos_control',$id->value,$actor,
                $before === null ? null : $this->licenseAuditProfile($this->licenseRecord($before)) + ['period'=>$latest ? $this->licensePeriodRecord($latest) : null],
                $this->licenseAuditProfile($saved) + ['period'=>$period],$requestId,null,'Ficha de licencia.');
            return $saved;
        });
    }

    private function licenseAuditProfile(array $license): array
    {
        return $license + ['custodian'=>$license['manager'],'department'=>$license['area']];
    }

    public function assignLicense(UserId $actor, EntityId $id, EntityId $target, string $mode, string $reference, string $requestId, ?array $installation = null): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$target,$mode,$reference,$requestId,$installation): array {
            $row = $this->lockLicense($actor,$id);
            if ($row['modalidad'] !== $mode || !in_array($mode,['PERSONA','EQUIPO'],true)
                || !in_array($row['vigencia'],['VIGENTE','POR_VENCER'],true)) {
                throw new HttpFailure(409,'Completa la ficha y verifica que la licencia esté vigente y se maneje por cupos.');
            }
            $destination = $this->query('SELECT * FROM ('.$this->licenseTargetSelect($mode).') t WHERE id=?',[$target->value])->fetch();
            if (!$destination) { throw new HttpFailure(409,'El destino ya no está disponible.'); }
            $column = $mode === 'PERSONA' ? 'responsable_id' : 'equipo_id';
            if ($this->query("SELECT 1 FROM licencia_asignaciones WHERE licencia_id=? AND $column=? AND vigente=1",[$id->value,$target->value])->fetchColumn()) {
                throw new HttpFailure(409,'Este destino ya tiene un cupo de la licencia.');
            }
            $future = $row['cupos_programados'];
            if ((int)$row['asignados'] >= (int)$row['cupos']) { throw new HttpFailure(409,'Ya se ocuparon todos los cupos.'); }
            if ($future !== null && (int)$row['asignados'] >= (int)$future) {
                throw new HttpFailure(409,'La próxima renovación tiene menos cupos. Revisa el saldo programado.');
            }
            $label = $destination['name'].($mode === 'EQUIPO' && $destination['detail'] ? ' · '.$destination['detail'] : '');
            $this->query("INSERT INTO licencia_asignaciones (licencia_id,$column,destino,asignada_por,referencia_asignacion) VALUES (?,?,?,?,?)",
                [$id->value,$target->value,$label,$actor->value,$reference]);
            $assignment = $this->connection()->lastInsertId();
            if ($installation !== null) {
                if ($mode !== 'PERSONA') { throw new HttpFailure(400,'Registra cuentas únicamente en licencias por persona.'); }
                $this->writeLicenseInstallations($id,$assignment,$installation);
            } elseif ($mode === 'PERSONA' && $this->hasLicenseInstallationSchema()) {
                throw new HttpFailure(400,'Indica el usuario o correo de la cuenta de la licencia.');
            }
            $this->touchLicense($id);
            $this->changeAudit('LICENCIA_ASIGNADA','activos_control',$id->value,$actor,null,
                ['assignmentId'=>$assignment,'targetId'=>$target->value,'mode'=>$mode,'custodian'=>$label,'evidence'=>$reference,
                    'department'=>$row['area']]+($installation ?? []),$requestId,$mode === 'EQUIPO' ? $target->value : null,'Asignación de cupo.');
            return $this->licenseRecord($this->licenseRow($id));
        });
    }

    private function writeLicenseInstallations(EntityId $license, string $assignment, array $installation): void
    {
        if (!$this->hasLicenseInstallationSchema()) {
            throw new HttpFailure(503,'Aplica 019_compras_instalaciones.sql para registrar las instalaciones.');
        }
        if ($this->query('SELECT 1 FROM licencia_asignaciones WHERE licencia_id=? AND id<>? AND cuenta=? AND vigente=1',
            [$license->value,$assignment,$installation['account']])->fetchColumn()) {
            throw new HttpFailure(409,'Esta cuenta ya está asignada a otra persona de la licencia.');
        }
        $ids = $installation['equipmentIds'];
        if ($ids !== []) {
            $slots = implode(',',array_fill(0,count($ids),'?'));
            $registered = $this->query("SELECT COUNT(DISTINCT id) FROM v_inventario_actual WHERE id IN ($slots)
                AND estado_operativo NOT IN ('BAJA','LEGADO_3') AND NOT (tipo='OTRO' AND estado_operativo='LEGADO_0')",$ids)->fetchColumn();
            if ((int)$registered !== count($ids)) { throw new HttpFailure(409,'Selecciona equipos vigentes para las instalaciones.'); }
        }
        $this->query('UPDATE licencia_asignaciones SET cuenta=? WHERE id=?',[$installation['account'],$assignment]);
        $this->query('DELETE FROM licencia_instalaciones WHERE asignacion_id=?',[$assignment]);
        foreach ($ids as $index=>$equipment) {
            $this->query('INSERT INTO licencia_instalaciones (asignacion_id,ranura,equipo_id) VALUES (?,?,?)',
                [$assignment,$index+1,$equipment]);
        }
    }

    public function updateLicenseInstallation(UserId $actor, EntityId $id, EntityId $assignment, string $version, array $installation, string $requestId): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$assignment,$version,$installation,$requestId): array {
            $row = $this->lockLicense($actor,$id,$version);
            $current = $this->query($this->licenseAssignmentSelect().' WHERE s.id=? AND s.licencia_id=? AND s.vigente=1',
                [$assignment->value,$id->value])->fetch();
            if (!$current || $current['responsable_id'] === null || $row['modalidad'] !== 'PERSONA') {
                throw new HttpFailure(404,'Asignación vigente por persona no encontrada.');
            }
            $before = $this->licenseAssignmentRecord($current);
            $this->writeLicenseInstallations($id,$assignment->value,$installation);
            $this->touchLicense($id);
            $context = ['assignmentId'=>$assignment->value,'custodian'=>$before['target'],'department'=>$row['area']];
            $this->changeAudit('LICENCIA_INSTALACIONES_ACTUALIZADAS','activos_control',$id->value,$actor,
                $context+['account'=>$before['account'],'equipmentIds'=>array_column($before['installations'],'id')],
                $context+$installation,$requestId,null,'Actualización de la cuenta y sus equipos.');
            return $this->licenseRecord($this->licenseRow($id));
        });
    }

    public function releaseLicense(UserId $actor, EntityId $id, EntityId $assignment, string $reference, string $requestId): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$assignment,$reference,$requestId): array {
            $row = $this->lockLicense($actor,$id);
            $saved = $this->query('SELECT * FROM licencia_asignaciones WHERE id=? AND licencia_id=? FOR UPDATE',[$assignment->value,$id->value])->fetch();
            if (!$saved) { throw new HttpFailure(404,'Asignación no encontrada.'); }
            if ($saved['liberada_en'] !== null) {
                if ($saved['referencia_liberacion'] === $reference) { return $this->licenseRecord($row); }
                throw new HttpFailure(409,'Esta asignación ya fue liberada.');
            }
            $this->query('UPDATE licencia_asignaciones SET liberada_en=GREATEST(asignada_en,UTC_TIMESTAMP(6)),
                liberada_por=?,referencia_liberacion=? WHERE id=?',[$actor->value,$reference,$assignment->value]);
            $this->touchLicense($id);
            $context = ['assignmentId'=>$assignment->value,'targetId'=>(string)($saved['responsable_id'] ?? $saved['equipo_id']),
                'mode'=>$saved['equipo_id'] === null ? 'PERSONA' : 'EQUIPO','department'=>$row['area']];
            $this->changeAudit('LICENCIA_LIBERADA','activos_control',$id->value,$actor,$context+['custodian'=>$saved['destino']],
                $context+['evidence'=>$reference],$requestId,$saved['equipo_id'] === null ? null : (string)$saved['equipo_id'],'Retiro confirmado y cupo liberado.');
            return $this->licenseRecord($this->licenseRow($id));
        });
    }

    public function renewLicense(UserId $actor, EntityId $id, string $version, array $period, string $requestId): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$version,$period,$requestId): array {
            $row = $this->lockLicense($actor,$id,$version);
            $last = $this->licensePeriods($id)[0] ?? null;
            $this->validateLicensePeriod($period,$row['modalidad'],(int)$row['asignados'],$row['cobertura'],true);
            if (!$last || $last['regimen'] !== 'TEMPORAL' || $last['inicio'] === null || $last['fin'] === null || $last['referencia'] === null) {
                throw new HttpFailure(409,'Registra primero la vigencia temporal anterior.');
            }
            if ($period['start'] <= $last['fin']) { throw new HttpFailure(400,'La renovación debe comenzar después del vencimiento anterior.'); }
            $this->writeLicensePeriod($actor,$id,$period);
            $next = $this->connection()->lastInsertId();
            $this->touchLicense($id);
            $this->changeAudit('LICENCIA_RENOVADA','activos_control',$id->value,$actor,$this->licensePeriodRecord($last),
                $period+['periodId'=>$next,'evidence'=>$period['reference'],'department'=>$row['area']],$requestId,null,'Renovación de vigencia.');
            return $this->licenseRecord($this->licenseRow($id));
        });
    }

    public function closeLicense(UserId $actor, EntityId $id, string $version, string $reason, string $reference, string $requestId): array
    {
        $this->requireLicenseSchema();
        return $this->transaction(function () use ($actor,$id,$version,$reason,$reference,$requestId): array {
            $before = $this->lockLicense($actor,$id,$version);
            if ((int)$before['asignados'] > 0) { throw new HttpFailure(409,'Libera las asignaciones activas antes de cerrar la licencia.'); }
            $this->query("UPDATE activos_control SET estado='BAJA' WHERE id=?",[$id->value]);
            $this->touchLicense($id);
            $after = $this->licenseRecord($this->licenseRow($id));
            $this->changeAudit('LICENCIA_CERRADA','activos_control',$id->value,$actor,$this->licenseAuditProfile($this->licenseRecord($before)),
                $this->licenseAuditProfile($after)+['evidence'=>$reference],$requestId,null,$reason);
            return $after;
        });
    }

}
