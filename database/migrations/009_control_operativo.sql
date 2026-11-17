-- Controles de Inventario IT. Aplicar después de 008_salidas_activos.sql.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS resguardos_firmados (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    asignacion_id BIGINT UNSIGNED NOT NULL,
    archivo CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    tamano INT UNSIGNED NOT NULL,
    cargado_por BIGINT UNSIGNED NOT NULL,
    cargado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY uq_firmado_archivo (archivo),
    UNIQUE KEY uq_firmado_contenido (asignacion_id, sha256),
    CONSTRAINT fk_firmado_asignacion FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id),
    CONSTRAINT fk_firmado_actor FOREIGN KEY (cargado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_firmado_tamano CHECK (tamano BETWEEN 1 AND 8388608)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activos_devoluciones (
    asignacion_id BIGINT UNSIGNED PRIMARY KEY,
    datos JSON NOT NULL,
    preparado_por BIGINT UNSIGNED NOT NULL,
    actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    impresion_en DATETIME(6) NULL,
    movimiento_id BIGINT UNSIGNED NULL,
    recepcion JSON NULL,
    UNIQUE KEY uq_devolucion_movimiento (movimiento_id),
    CONSTRAINT fk_devolucion_asignacion FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id),
    CONSTRAINT fk_devolucion_preparacion FOREIGN KEY (preparado_por) REFERENCES usuarios(id),
    CONSTRAINT fk_devolucion_movimiento FOREIGN KEY (movimiento_id) REFERENCES activos_movimientos(id),
    CONSTRAINT ck_devolucion_recepcion CHECK (
        (movimiento_id IS NULL AND recepcion IS NULL)
        OR (movimiento_id IS NOT NULL AND recepcion IS NOT NULL AND impresion_en IS NOT NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE activos_movimientos ADD COLUMN IF NOT EXISTS baja_detalle JSON NULL AFTER controles;
ALTER TABLE activos_salida_items ADD COLUMN IF NOT EXISTS sap_estado ENUM('BLOQUEADO','SIN_CUENTA') NULL AFTER evidencia;
