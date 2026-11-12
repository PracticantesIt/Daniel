-- Aplicar en la base de Inventario IT después de 005_ciclo_activos.sql.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS activos_salidas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    responsable_id BIGINT UNSIGNED NOT NULL,
    folio VARCHAR(100) NOT NULL,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    cerrado_por BIGINT UNSIGNED NULL,
    cerrado_en DATETIME(6) NULL,
    UNIQUE KEY uq_activo_salida_folio (responsable_id, folio),
    KEY ix_activo_salida_estado (cerrado_en, id),
    CONSTRAINT fk_activo_salida_responsable FOREIGN KEY (responsable_id) REFERENCES responsables(id),
    CONSTRAINT fk_activo_salida_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
    CONSTRAINT fk_activo_salida_cierre FOREIGN KEY (cerrado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_activo_salida_cierre CHECK ((cerrado_por IS NULL) = (cerrado_en IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activos_salida_items (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    salida_id BIGINT UNSIGNED NOT NULL,
    tipo ENUM('EQUIPO','ACCESOS','OTRO') NOT NULL,
    concepto VARCHAR(180) NOT NULL,
    asignacion_id BIGINT UNSIGNED NULL,
    resultado ENUM('PENDIENTE','COMPLETADO','EXCEPCION') NOT NULL DEFAULT 'PENDIENTE',
    fecha DATE NULL,
    evidencia VARCHAR(500) NULL,
    movimiento_id BIGINT UNSIGNED NULL,
    revisado_por BIGINT UNSIGNED NULL,
    revisado_en DATETIME(6) NULL,
    UNIQUE KEY uq_activo_salida_asignacion (salida_id, asignacion_id),
    KEY ix_activo_salida_items_estado (salida_id, resultado),
    CONSTRAINT fk_activo_salida_item FOREIGN KEY (salida_id) REFERENCES activos_salidas(id),
    CONSTRAINT fk_activo_salida_asignacion FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id),
    CONSTRAINT fk_activo_salida_movimiento FOREIGN KEY (movimiento_id) REFERENCES activos_movimientos(id),
    CONSTRAINT fk_activo_salida_revisor FOREIGN KEY (revisado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_activo_salida_item_tipo CHECK ((tipo = 'EQUIPO') = (asignacion_id IS NOT NULL)),
    CONSTRAINT ck_activo_salida_item_movimiento CHECK (
        (tipo = 'EQUIPO' AND resultado = 'COMPLETADO') = (movimiento_id IS NOT NULL)
    ),
    CONSTRAINT ck_activo_salida_item_revision CHECK (
        (resultado = 'PENDIENTE' AND fecha IS NULL AND evidencia IS NULL AND revisado_por IS NULL AND revisado_en IS NULL)
        OR (resultado <> 'PENDIENTE' AND fecha IS NOT NULL AND evidencia IS NOT NULL
            AND CHAR_LENGTH(TRIM(evidencia)) > 0 AND revisado_por IS NOT NULL AND revisado_en IS NOT NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
