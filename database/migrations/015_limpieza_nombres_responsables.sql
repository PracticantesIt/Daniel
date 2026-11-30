-- GRAMMER · Normaliza nombres de responsables del catálogo activo.
-- Conserva las claves, los vínculos y el texto de origen en la auditoría.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

DROP TEMPORARY TABLE IF EXISTS tmp_nombres_responsables;
CREATE TEMPORARY TABLE tmp_nombres_responsables (
    id BIGINT UNSIGNED PRIMARY KEY,
    anterior VARCHAR(180) NOT NULL,
    nuevo VARCHAR(180) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

START TRANSACTION;
-- El registro de equipos usa este mismo bloqueo para resolver responsables.
SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE;

INSERT INTO tmp_nombres_responsables(id,anterior,nuevo)
SELECT candidato.id,candidato.nombre,candidato.nuevo
FROM (
    SELECT r.id,r.nombre,
        CASE
            WHEN r.tipo='PERSONA' AND r.limpio REGEXP '(*UCP)^[0-9]{1,2} [[:alpha:]][^ ]* [[:alpha:]]'
                AND EXISTS (
                    SELECT 1 FROM auditoria_eventos a
                    WHERE a.accion='EQUIPO_IMPORTADO' AND a.entidad='equipos'
                        AND BINARY JSON_VALUE(a.despues,'$.assignment.responsible.code')=BINARY r.codigo
                        AND BINARY JSON_VALUE(a.despues,'$.assignment.responsible.name')=BINARY r.nombre
                )
                THEN REGEXP_REPLACE(r.limpio,'^[0-9]{1,2} ','')
            ELSE r.limpio
        END AS nuevo
    FROM (
        SELECT id,codigo,tipo,nombre,TRIM(REGEXP_REPLACE(nombre,'(*UCP)[[:space:]]+',' ')) AS limpio
        FROM responsables
        WHERE activo=1
    ) AS r
) AS candidato
WHERE candidato.nuevo<>'' AND BINARY candidato.nombre<>BINARY candidato.nuevo;

INSERT INTO auditoria_eventos(accion,entidad,entidad_id,antes,despues,motivo)
SELECT 'RESPONSABLE_NOMBRE_DEPURADO','responsables',CAST(id AS CHAR),
    JSON_OBJECT('name',anterior),JSON_OBJECT('name',nuevo),
    'Limpieza de espacios y prefijos comprobados en la importación original.'
FROM tmp_nombres_responsables;

UPDATE responsables r
JOIN tmp_nombres_responsables t ON t.id=r.id
SET r.nombre=t.nuevo
WHERE BINARY r.nombre=BINARY t.anterior;

SELECT ROW_COUNT() AS nombres_actualizados;
COMMIT;
DROP TEMPORARY TABLE tmp_nombres_responsables;
