-- Seguimiento de nuevas altas sin reinterpretar los registros históricos.
-- La fecha de llegada es opcional y nunca se infiere de la fecha de registro.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

ALTER TABLE equipos
    ADD COLUMN etapa_seguimiento ENUM('ANTERIOR','NUEVO') NOT NULL DEFAULT 'ANTERIOR' AFTER creado_en;

ALTER TABLE activos_control
    ADD COLUMN etapa_seguimiento ENUM('ANTERIOR','NUEVO') NOT NULL DEFAULT 'ANTERIOR' AFTER creado_en,
    ADD COLUMN fecha_llegada DATE NULL AFTER fecha_compra,
    ADD COLUMN proveedor VARCHAR(160) NULL AFTER fecha_llegada,
    ADD COLUMN vigencia_desde DATE NULL AFTER proveedor,
    ADD COLUMN vigencia_hasta DATE NULL AFTER vigencia_desde,
    ADD COLUMN referencia_contrato VARCHAR(500) NULL AFTER vigencia_hasta,
    ADD CONSTRAINT ck_activos_vigencia CHECK (
        vigencia_desde IS NULL OR vigencia_hasta IS NULL OR vigencia_desde <= vigencia_hasta
    );

-- Solo las altas de la aplicación con auditoría desde el inicio del seguimiento
-- se reconocen como nuevas. Los registros importados o sin esa evidencia quedan anteriores.
UPDATE equipos e
SET etapa_seguimiento='NUEVO'
WHERE EXISTS (
    SELECT 1 FROM auditoria_eventos a
    WHERE a.equipo_id=e.id AND a.accion='EQUIPO_CREADO'
        AND a.ocurrido_en >= '2026-11-18 06:00:00.000000'
);

UPDATE activos_control c
SET etapa_seguimiento='NUEVO'
WHERE c.equipo_id IS NULL AND EXISTS (
    SELECT 1 FROM auditoria_eventos a
    WHERE a.entidad='activos_control' AND a.entidad_id=CAST(c.id AS CHAR)
        AND a.accion='ACTIVO_CREADO' AND a.ocurrido_en >= '2026-11-18 06:00:00.000000'
);
