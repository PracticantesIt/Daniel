-- Metadatos aditivos para Inventario IT.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

ALTER TABLE responsables
    ADD COLUMN IF NOT EXISTS numero_nomina VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD UNIQUE KEY IF NOT EXISTS uq_responsable_nomina (numero_nomina),
    ADD COLUMN IF NOT EXISTS area_origen_id BIGINT UNSIGNED NULL,
    ADD CONSTRAINT fk_responsable_area_origen FOREIGN KEY IF NOT EXISTS (area_origen_id) REFERENCES areas(id);

CREATE TABLE IF NOT EXISTS resguardo_asignaciones (
    resguardo_id BIGINT UNSIGNED NOT NULL,
    asignacion_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (resguardo_id, asignacion_id),
    KEY ix_resguardo_asignaciones (asignacion_id),
    CONSTRAINT fk_resguardo_ref FOREIGN KEY (resguardo_id) REFERENCES resguardos(id),
    CONSTRAINT fk_resguardo_custodio FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id)
) ENGINE=InnoDB;

ALTER TABLE resguardos
    ADD COLUMN IF NOT EXISTS pdf MEDIUMBLOB NULL,
    ADD COLUMN IF NOT EXISTS pdf_sha256 BINARY(32) NULL;

ALTER TABLE resguardos_firmados
    ADD COLUMN IF NOT EXISTS resguardo_id BIGINT UNSIGNED NULL,
    ADD COLUMN IF NOT EXISTS contenido MEDIUMBLOB NULL,
    ADD UNIQUE KEY IF NOT EXISTS uq_firmado_resguardo (resguardo_id),
    ADD CONSTRAINT fk_firmado_resguardo FOREIGN KEY IF NOT EXISTS (resguardo_id) REFERENCES resguardos(id);

-- Solo vincula documentos anteriores cuando la propia auditoría identifica la asignación.
INSERT IGNORE INTO resguardo_asignaciones (resguardo_id, asignacion_id)
SELECT d.id,a.id FROM resguardos d JOIN auditoria_eventos ev
    ON ev.entidad='resguardos' AND ev.entidad_id=d.id AND ev.accion='RESGUARDO_GENERADO'
JOIN asignaciones a ON a.equipo_id=d.equipo_id AND a.responsable_id IS NOT NULL
WHERE JSON_UNQUOTE(JSON_EXTRACT(ev.despues,'$.assignmentId'))=CAST(a.id AS CHAR)
    OR JSON_CONTAINS(JSON_EXTRACT(ev.despues,'$.assignmentIds'),JSON_QUOTE(CAST(a.id AS CHAR)))=1;

-- Las copias antiguas sin ID guardaban el nombre. Se vinculan solo si
-- el nombre de la copia y la fecha identifican una única asignación.
INSERT IGNORE INTO resguardo_asignaciones (resguardo_id, asignacion_id)
SELECT d.id,MIN(a.id)
FROM resguardos d JOIN asignaciones a ON a.equipo_id=d.equipo_id
    AND a.iniciada_en<=d.creado_en AND (a.finalizada_en IS NULL OR a.finalizada_en>=d.creado_en)
JOIN responsables r ON r.id=a.responsable_id
WHERE NULLIF(JSON_UNQUOTE(JSON_EXTRACT(d.datos_equipo,'$.recipient')),'') IS NOT NULL
    AND BINARY JSON_UNQUOTE(JSON_EXTRACT(d.datos_equipo,'$.recipient'))=BINARY r.nombre
    AND NOT EXISTS (SELECT 1 FROM resguardo_asignaciones l WHERE l.resguardo_id=d.id)
GROUP BY d.id
HAVING COUNT(*)=1;
