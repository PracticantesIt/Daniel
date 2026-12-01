-- Inventario IT. Ejecutar después de 011_seguimiento_licencias.sql.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS licencias (
    activo_id BIGINT UNSIGNED PRIMARY KEY,
    edicion VARCHAR(120) NULL,
    modalidad ENUM('PERSONA','EQUIPO','SITIO') NULL,
    gestor_id BIGINT UNSIGNED NULL,
    area_id BIGINT UNSIGNED NULL,
    cobertura VARCHAR(250) NULL,
    CONSTRAINT fk_licencia_activo FOREIGN KEY (activo_id) REFERENCES activos_control(id),
    CONSTRAINT fk_licencia_gestor FOREIGN KEY (gestor_id) REFERENCES responsables(id),
    CONSTRAINT fk_licencia_area FOREIGN KEY (area_id) REFERENCES areas(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS licencia_periodos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    licencia_id BIGINT UNSIGNED NOT NULL,
    regimen ENUM('TEMPORAL','PERPETUA') NULL,
    inicio DATE NULL,
    fin DATE NULL,
    cupos INT UNSIGNED NULL,
    proveedor VARCHAR(160) NULL,
    referencia VARCHAR(500) NULL,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    KEY ix_licencia_periodo (licencia_id, inicio, fin),
    CONSTRAINT fk_periodo_licencia FOREIGN KEY (licencia_id) REFERENCES licencias(activo_id),
    CONSTRAINT fk_periodo_actor FOREIGN KEY (creado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_periodo_fechas CHECK (inicio IS NULL OR fin IS NULL OR inicio <= fin),
    CONSTRAINT ck_periodo_perpetuo CHECK (regimen <> 'PERPETUA' OR fin IS NULL),
    CONSTRAINT ck_periodo_cupos CHECK (cupos IS NULL OR cupos BETWEEN 1 AND 1000000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS licencia_asignaciones (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    licencia_id BIGINT UNSIGNED NOT NULL,
    responsable_id BIGINT UNSIGNED NULL,
    equipo_id BIGINT UNSIGNED NULL,
    destino VARCHAR(420) NOT NULL,
    asignada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    asignada_por BIGINT UNSIGNED NOT NULL,
    referencia_asignacion VARCHAR(500) NOT NULL,
    liberada_en DATETIME(6) NULL,
    liberada_por BIGINT UNSIGNED NULL,
    referencia_liberacion VARCHAR(500) NULL,
    vigente TINYINT GENERATED ALWAYS AS (CASE WHEN liberada_en IS NULL THEN 1 ELSE NULL END) STORED,
    UNIQUE KEY uq_licencia_persona (licencia_id, responsable_id, vigente),
    UNIQUE KEY uq_licencia_equipo (licencia_id, equipo_id, vigente),
    KEY ix_licencia_asignada (licencia_id, vigente),
    KEY ix_licencia_responsable (responsable_id, vigente),
    KEY ix_licencia_dispositivo (equipo_id, vigente),
    CONSTRAINT fk_asignacion_licencia FOREIGN KEY (licencia_id) REFERENCES licencias(activo_id),
    CONSTRAINT fk_asig_lic_responsable FOREIGN KEY (responsable_id) REFERENCES responsables(id),
    CONSTRAINT fk_asig_lic_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
    CONSTRAINT fk_asig_lic_actor FOREIGN KEY (asignada_por) REFERENCES usuarios(id),
    CONSTRAINT fk_asig_lic_libero FOREIGN KEY (liberada_por) REFERENCES usuarios(id),
    CONSTRAINT ck_asig_lic_destino CHECK ((responsable_id IS NULL) <> (equipo_id IS NULL)),
    CONSTRAINT ck_asig_lic_cierre CHECK (
        (liberada_en IS NULL AND liberada_por IS NULL AND referencia_liberacion IS NULL)
        OR (liberada_en IS NOT NULL AND liberada_en >= asignada_en AND liberada_por IS NOT NULL AND referencia_liberacion IS NOT NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conserva el identificador, propietario y clasificación de las fichas existentes.
-- Los datos de asignación y cupos se completan a partir de evidencia.
START TRANSACTION;
SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE;

INSERT INTO licencias (activo_id)
SELECT id FROM activos_control c WHERE c.equipo_id IS NULL AND c.categoria='SOFTWARE'
    AND NOT EXISTS (SELECT 1 FROM licencias l WHERE l.activo_id=c.id);

INSERT INTO licencia_periodos (licencia_id,regimen,inicio,fin,proveedor,referencia,creado_por,creado_en)
SELECT c.id,IF(c.vigencia_hasta IS NULL,NULL,'TEMPORAL'),c.vigencia_desde,c.vigencia_hasta,
    c.proveedor,c.referencia_contrato,c.creado_por,c.creado_en
FROM activos_control c JOIN licencias l ON l.activo_id=c.id
WHERE NOT EXISTS (SELECT 1 FROM licencia_periodos p WHERE p.licencia_id=c.id);

COMMIT;
