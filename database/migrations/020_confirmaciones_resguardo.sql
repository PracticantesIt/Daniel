-- Aplicar después de 018 en cada base de Inventario IT.
CREATE TABLE IF NOT EXISTS resguardo_confirmaciones (
    resguardo_id BIGINT UNSIGNED NOT NULL,
    asignacion_id BIGINT UNSIGNED NOT NULL,
    token_sha256 BINARY(32) NOT NULL,
    documento_sha256 BINARY(32) NOT NULL,
    nombre VARCHAR(180) NOT NULL,
    area VARCHAR(120) NULL,
    texto_aceptacion VARCHAR(300) NOT NULL,
    solicitado_por BIGINT UNSIGNED NOT NULL,
    solicitada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    vence_en DATETIME(6) NOT NULL,
    revocada_en DATETIME(6) NULL,
    confirmada_en DATETIME(6) NULL,
    verificacion ENUM('ENLACE','ENLACE_NOMINA') NULL,
    PRIMARY KEY (resguardo_id,asignacion_id),
    UNIQUE KEY uq_confirmacion_token (token_sha256),
    KEY ix_confirmacion_asignacion (asignacion_id,confirmada_en),
    CONSTRAINT fk_confirmacion_resguardo_asignado FOREIGN KEY (resguardo_id,asignacion_id)
        REFERENCES resguardo_asignaciones(resguardo_id,asignacion_id),
    CONSTRAINT fk_confirmacion_solicitante FOREIGN KEY (solicitado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_confirmacion_cierre CHECK (
        (confirmada_en IS NULL AND verificacion IS NULL) OR
        (confirmada_en IS NOT NULL AND verificacion IS NOT NULL AND revocada_en IS NULL
            AND confirmada_en >= solicitada_en AND confirmada_en <= vence_en))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
