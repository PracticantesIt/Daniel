-- Ejecutar en la base seleccionada después de 018_identidad_resguardos.sql.
-- Las fechas históricas de activos_control se conservan.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE equipos
    ADD COLUMN IF NOT EXISTS fecha_compra DATE NULL,
    ADD INDEX IF NOT EXISTS ix_equipos_compra (fecha_compra, id);

ALTER TABLE licencia_asignaciones
    ADD COLUMN IF NOT EXISTS cuenta VARCHAR(180) NULL,
    ADD UNIQUE INDEX IF NOT EXISTS uq_licencia_cuenta_vigente (licencia_id, cuenta, vigente);

CREATE TABLE IF NOT EXISTS licencia_instalaciones (
    asignacion_id BIGINT UNSIGNED NOT NULL,
    ranura TINYINT UNSIGNED NOT NULL,
    equipo_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (asignacion_id, ranura),
    UNIQUE KEY uq_instalacion_equipo (asignacion_id, equipo_id),
    KEY ix_instalacion_equipo (equipo_id, asignacion_id),
    CONSTRAINT ck_instalacion_ranura CHECK (ranura BETWEEN 1 AND 3),
    CONSTRAINT fk_instalacion_asignacion FOREIGN KEY (asignacion_id) REFERENCES licencia_asignaciones(id),
    CONSTRAINT fk_instalacion_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
