-- Ejecutar una vez en la misma base de Inventario IT.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS activos_control (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    equipo_id BIGINT UNSIGNED NULL,
    codigo VARCHAR(50) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
    nombre VARCHAR(180) NULL,
    categoria ENUM('INFORMACION','HARDWARE','SOFTWARE','RED','OT','SEGURIDAD_FISICA','CLOUD','TERCEROS') NOT NULL,
    propietario VARCHAR(160) NULL,
    custodio VARCHAR(180) NULL,
    departamento VARCHAR(120) NULL,
    ubicacion VARCHAR(120) NULL,
    fecha_compra DATE NULL,
    clasificacion ENUM('PUBLICA','INTERNA','CONFIDENCIAL','RESTRINGIDA') NULL,
    confidencialidad ENUM('BAJA','MEDIA','ALTA') NULL,
    integridad ENUM('BAJA','MEDIA','ALTA') NULL,
    disponibilidad ENUM('BAJA','MEDIA','ALTA') NULL,
    estado ENUM('ACTIVO','BAJA') NOT NULL DEFAULT 'ACTIVO',
    descripcion TEXT NULL,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY uq_activo_control_equipo (equipo_id),
    UNIQUE KEY uq_activo_control_codigo (codigo),
    KEY ix_activo_control_categoria (categoria, id),
    CONSTRAINT fk_activo_control_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
    CONSTRAINT fk_activo_control_actor FOREIGN KEY (creado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_activo_control_identidad CHECK (
        (equipo_id IS NULL AND codigo IS NOT NULL AND nombre IS NOT NULL) OR
        (equipo_id IS NOT NULL AND codigo IS NULL AND nombre IS NULL AND categoria <> 'INFORMACION'
         AND custodio IS NULL AND departamento IS NULL AND ubicacion IS NULL AND estado = 'ACTIVO')
    ),
    CONSTRAINT ck_activo_control_cia CHECK (
        categoria = 'INFORMACION' OR
        (confidencialidad IS NULL AND integridad IS NULL AND disponibilidad IS NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activos_apoyos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    informacion_id BIGINT UNSIGNED NOT NULL,
    apoyo_id BIGINT UNSIGNED NOT NULL,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY uq_activo_apoyo (informacion_id, apoyo_id),
    KEY ix_activo_apoyo_destino (apoyo_id),
    CONSTRAINT fk_activo_apoyo_fuente FOREIGN KEY (informacion_id) REFERENCES activos_control(id),
    CONSTRAINT fk_activo_apoyo_destino FOREIGN KEY (apoyo_id) REFERENCES activos_control(id),
    CONSTRAINT fk_activo_apoyo_actor FOREIGN KEY (creado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_activo_apoyo_distinto CHECK (informacion_id <> apoyo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activos_movimientos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    activo_id BIGINT UNSIGNED NOT NULL,
    asignacion_id BIGINT UNSIGNED NULL,
    tipo ENUM('RECEPCION','CAMBIO','VERIFICACION','INCIDENTE','DEVOLUCION','REPARACION','DISPOSICION','SEGURIDAD') NOT NULL,
    fecha DATE NOT NULL,
    resultado VARCHAR(32) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
    custodio VARCHAR(180) NULL,
    detalle TEXT NULL,
    evidencia VARCHAR(500) NULL,
    proveedor VARCHAR(160) NULL,
    autorizado_por VARCHAR(160) NULL,
    controles JSON NULL,
    actor_id BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    KEY ix_activo_movimiento_historia (activo_id, fecha, id),
    KEY ix_activo_movimiento_tipo (tipo, fecha, id),
    CONSTRAINT fk_activo_movimiento_activo FOREIGN KEY (activo_id) REFERENCES activos_control(id),
    CONSTRAINT fk_activo_movimiento_asignacion FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id),
    CONSTRAINT fk_activo_movimiento_actor FOREIGN KEY (actor_id) REFERENCES usuarios(id),
    CONSTRAINT ck_activo_movimiento_controles CHECK (
        (tipo = 'SEGURIDAD' AND controles IS NOT NULL) OR (tipo <> 'SEGURIDAD' AND controles IS NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
