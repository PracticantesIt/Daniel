-- Registra los envíos por correo de cada revisión de un acta.
CREATE TABLE IF NOT EXISTS actas_devolucion_correos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    acta_id BIGINT UNSIGNED NOT NULL,
    token_sha256 BINARY(32) NOT NULL,
    token_base_sha256 BINARY(32) NOT NULL,
    destinatario VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    enviado_por BIGINT UNSIGNED NOT NULL,
    solicitado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    enviado_en DATETIME(6) NULL,
    revocado_en DATETIME(6) NULL,
    estado ENUM('ENVIANDO','ENVIADO','ERROR') NOT NULL DEFAULT 'ENVIANDO',
    UNIQUE KEY uq_acta_correo_token (token_sha256),
    KEY ix_acta_correo_envios (acta_id,token_base_sha256,id),
    CONSTRAINT fk_acta_correo_firma FOREIGN KEY (acta_id) REFERENCES actas_devolucion_firmas(id),
    CONSTRAINT fk_acta_correo_actor FOREIGN KEY (enviado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_acta_correo_fecha CHECK ((estado='ENVIADO') = (enviado_en IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
