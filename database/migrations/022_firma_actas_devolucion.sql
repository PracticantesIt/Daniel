-- Firma personal por enlace para un acta individual o conjunta.
CREATE TABLE IF NOT EXISTS actas_devolucion_firmas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    responsable_id BIGINT UNSIGNED NOT NULL,
    solicitado_por BIGINT UNSIGNED NOT NULL,
    revision_sha256 BINARY(32) NOT NULL,
    token_sha256 BINARY(32) NOT NULL,
    pdf_sha256 BINARY(32) NOT NULL,
    pdf MEDIUMBLOB NOT NULL,
    nombre VARCHAR(180) NOT NULL,
    area VARCHAR(120) NOT NULL,
    equipos VARCHAR(150) NOT NULL,
    fecha DATE NOT NULL,
    texto_aceptacion VARCHAR(400) NOT NULL,
    solicitada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    vence_en DATETIME(6) NOT NULL,
    firmada_en DATETIME(6) NULL,
    verificacion ENUM('ENLACE','ENLACE_NOMINA') NULL,
    UNIQUE KEY uq_acta_firma_revision (revision_sha256),
    UNIQUE KEY uq_acta_firma_token (token_sha256),
    CONSTRAINT fk_acta_firma_persona FOREIGN KEY (responsable_id) REFERENCES responsables(id),
    CONSTRAINT fk_acta_firma_actor FOREIGN KEY (solicitado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_acta_firma_pdf CHECK (OCTET_LENGTH(pdf) BETWEEN 1 AND 8388608),
    CONSTRAINT ck_acta_firma_verificacion CHECK ((firmada_en IS NULL) = (verificacion IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS actas_devolucion_firma_asignaciones (
    acta_id BIGINT UNSIGNED NOT NULL,
    asignacion_id BIGINT UNSIGNED NOT NULL,
    version DATETIME(6) NOT NULL,
    PRIMARY KEY (acta_id,asignacion_id),
    KEY ix_acta_firma_asignacion (asignacion_id,acta_id),
    CONSTRAINT fk_acta_firma_relacion FOREIGN KEY (acta_id) REFERENCES actas_devolucion_firmas(id),
    CONSTRAINT fk_acta_firma_asignacion FOREIGN KEY (asignacion_id) REFERENCES asignaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
