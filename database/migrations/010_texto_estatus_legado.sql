-- Retira la nota del estado importado. Conserva los códigos, relaciones y archivos almacenados.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

START TRANSACTION;
SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE;

SET @legacy_fragment = 'estado[[:space:]]*anterior[[:space:]]*:?[[:space:]]*[0-3][[:space:]]*[(][[:space:]]*sin[[:space:]]*reinterpre[[:space:]]*tar[[:space:]]*[)][.]?';
SET @legacy_marker = CONCAT('(?i)(?<![[:alnum:]_])', @legacy_fragment);
SET @whole_legacy_marker = CONCAT('(?i)^[[:space:]]*', @legacy_fragment, '[[:space:]]*$');
SET @legacy_note = CONCAT('(?im)^[[:blank:]]*', @legacy_fragment, '[[:blank:]]*(?:', CHAR(13), '?', CHAR(10), '|$)|', @legacy_marker);
SET @edge_space = '^[[:space:]]+|[[:space:]]+$';

UPDATE estados_equipo
SET nombre = CASE codigo
    WHEN 'LEGADO_0' THEN 'Por confirmar'
    WHEN 'LEGADO_1' THEN 'Operativo'
    WHEN 'LEGADO_2' THEN 'Mantenimiento'
    WHEN 'LEGADO_3' THEN 'Baja'
END
WHERE codigo IN ('LEGADO_0','LEGADO_1','LEGADO_2','LEGADO_3') AND nombre REGEXP @whole_legacy_marker;

SET @legacy_estados = ROW_COUNT();

UPDATE equipos
SET observaciones = NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(observaciones, @legacy_note, ''), @edge_space, ''), '')
WHERE observaciones REGEXP @legacy_marker;

SET @legacy_equipos = ROW_COUNT();

UPDATE asignaciones
SET observaciones = NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(observaciones, @legacy_note, ''), @edge_space, ''), '')
WHERE observaciones REGEXP @legacy_marker;

SET @legacy_asignaciones = ROW_COUNT();

UPDATE activos_movimientos
SET detalle = NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(detalle, @legacy_note, ''), @edge_space, ''), '')
WHERE detalle REGEXP @legacy_marker;

SET @legacy_movimientos = ROW_COUNT();

UPDATE activos_control
SET descripcion = NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(descripcion, @legacy_note, ''), @edge_space, ''), '')
WHERE descripcion REGEXP @legacy_marker;

SET @legacy_fichas = ROW_COUNT();

UPDATE auditoria_eventos
SET antes = JSON_SET(antes, '$.stateName',
    CASE REGEXP_SUBSTR(REGEXP_SUBSTR(JSON_VALUE(antes, '$.stateName'), @legacy_marker), '[0-3]')
      WHEN '0' THEN CASE JSON_VALUE(antes, '$.type')
        WHEN 'OTRO' THEN 'Baja'
        WHEN 'LAPTOP' THEN 'Almacén'
        WHEN 'PC' THEN 'Almacén'
        ELSE 'Por confirmar'
      END
      WHEN '1' THEN 'Operativo'
      WHEN '2' THEN 'Mantenimiento'
      WHEN '3' THEN 'Baja'
    END
)
WHERE JSON_VALUE(antes, '$.stateName') REGEXP @whole_legacy_marker;

SET @legacy_audit_antes = ROW_COUNT();

UPDATE auditoria_eventos
SET antes = JSON_SET(antes, '$.notes',
    NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(JSON_VALUE(antes, '$.notes'), @legacy_note, ''), @edge_space, ''), '')
)
WHERE JSON_VALUE(antes, '$.notes') REGEXP @legacy_marker;

SET @legacy_audit_antes = @legacy_audit_antes + ROW_COUNT();

UPDATE auditoria_eventos
SET despues = JSON_SET(despues, '$.stateName',
    CASE REGEXP_SUBSTR(REGEXP_SUBSTR(JSON_VALUE(despues, '$.stateName'), @legacy_marker), '[0-3]')
      WHEN '0' THEN CASE JSON_VALUE(despues, '$.type')
        WHEN 'OTRO' THEN 'Baja'
        WHEN 'LAPTOP' THEN 'Almacén'
        WHEN 'PC' THEN 'Almacén'
        ELSE 'Por confirmar'
      END
      WHEN '1' THEN 'Operativo'
      WHEN '2' THEN 'Mantenimiento'
      WHEN '3' THEN 'Baja'
    END
)
WHERE JSON_VALUE(despues, '$.stateName') REGEXP @whole_legacy_marker;

SET @legacy_audit_despues = ROW_COUNT();

UPDATE auditoria_eventos
SET despues = JSON_SET(despues, '$.notes',
    NULLIF(REGEXP_REPLACE(REGEXP_REPLACE(JSON_VALUE(despues, '$.notes'), @legacy_note, ''), @edge_space, ''), '')
)
WHERE JSON_VALUE(despues, '$.notes') REGEXP @legacy_marker;

SET @legacy_audit_despues = @legacy_audit_despues + ROW_COUNT();

UPDATE resguardos
SET datos_equipo = JSON_SET(datos_equipo, '$.condition',
    CASE REGEXP_SUBSTR(REGEXP_SUBSTR(JSON_VALUE(datos_equipo, '$.condition'), @legacy_marker), '[0-3]')
      WHEN '0' THEN CASE JSON_VALUE(datos_equipo, '$.type')
        WHEN 'OTRO' THEN 'Baja'
        WHEN 'LAPTOP' THEN 'Almacén'
        WHEN 'PC' THEN 'Almacén'
        ELSE 'Por confirmar'
      END
      WHEN '1' THEN 'Operativo'
      WHEN '2' THEN 'Mantenimiento'
      WHEN '3' THEN 'Baja'
    END
)
WHERE JSON_VALUE(datos_equipo, '$.condition') REGEXP @whole_legacy_marker;

SET @legacy_resguardos = ROW_COUNT();

INSERT INTO auditoria_eventos (accion, entidad, entidad_id, despues, motivo)
SELECT 'TEXTO_ESTATUS_DEPURADO', 'migraciones', '010',
  JSON_OBJECT('estados', @legacy_estados, 'equipos', @legacy_equipos, 'asignaciones', @legacy_asignaciones,
    'movimientos', @legacy_movimientos, 'fichas', @legacy_fichas, 'auditAntes', @legacy_audit_antes,
    'auditDespues', @legacy_audit_despues, 'resguardos', @legacy_resguardos),
  'Se depuró la nota automática de estatus en inventario, histórico y referencias de resguardo.'
WHERE @legacy_estados + @legacy_equipos + @legacy_asignaciones + @legacy_movimientos + @legacy_fichas
  + @legacy_audit_antes + @legacy_audit_despues + @legacy_resguardos > 0;

COMMIT;
