-- GRAMMER · Retira del catálogo los nombres de prueba sin vínculos.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

DROP TEMPORARY TABLE IF EXISTS tmp_responsables_de_prueba;
CREATE TEMPORARY TABLE tmp_responsables_de_prueba (
    id BIGINT UNSIGNED PRIMARY KEY,
    nombre VARCHAR(180) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

START TRANSACTION;
SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE;

INSERT INTO tmp_responsables_de_prueba (id,nombre)
SELECT r.id,r.nombre
FROM responsables r
WHERE r.activo=1 AND r.tipo='PERSONA'
    AND LOWER(TRIM(REGEXP_REPLACE(r.nombre,'(*UCP)[[:space:]]+',' '))) IN
        ('test','prueba','usuario test','usuario de prueba','responsable test','responsable de prueba')
    AND NOT EXISTS (SELECT 1 FROM asignaciones a WHERE a.responsable_id=r.id)
    AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.responsable_id=r.id)
    AND NOT EXISTS (SELECT 1 FROM activos_salidas s WHERE s.responsable_id=r.id)
    AND NOT EXISTS (
        SELECT 1 FROM auditoria_eventos ev
        WHERE (ev.accion='EQUIPO_IMPORTADO' AND ev.entidad='equipos'
                AND BINARY JSON_VALUE(ev.despues,'$.assignment.responsible.code')=BINARY r.codigo)
            OR (ev.accion='ENTREGA_ALMACEN_REGISTRADA'
                AND JSON_VALUE(ev.despues,'$.responsibleId')=CAST(r.id AS CHAR))
    );

UPDATE responsables r
JOIN tmp_responsables_de_prueba t ON t.id=r.id
SET r.activo=0;

INSERT INTO auditoria_eventos (accion,entidad,entidad_id,antes,despues,motivo)
SELECT 'RESPONSABLE_PRUEBA_DESACTIVADO','responsables',CAST(id AS CHAR),
    JSON_OBJECT('name',nombre,'active',TRUE),JSON_OBJECT('name',nombre,'active',FALSE),
    'Nombre de prueba sin vínculos operativos.'
FROM tmp_responsables_de_prueba;

COMMIT;
SELECT COUNT(*) AS responsables_de_prueba_desactivados FROM tmp_responsables_de_prueba;
SELECT COUNT(*) AS nombres_de_prueba_activos_por_revisar
FROM responsables
WHERE activo=1 AND tipo='PERSONA'
    AND LOWER(TRIM(REGEXP_REPLACE(nombre,'(*UCP)[[:space:]]+',' '))) IN
        ('test','prueba','usuario test','usuario de prueba','responsable test','responsable de prueba');
DROP TEMPORARY TABLE tmp_responsables_de_prueba;
