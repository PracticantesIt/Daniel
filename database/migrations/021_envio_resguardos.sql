-- Aplicar después de 020 en ambas bases de Inventario IT.
ALTER TABLE responsables
    ADD COLUMN IF NOT EXISTS correo VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NULL;

ALTER TABLE resguardos ADD COLUMN IF NOT EXISTS firmado_por_enlace_en DATETIME(6) NULL;

CREATE TABLE IF NOT EXISTS resguardo_correos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    resguardo_id BIGINT UNSIGNED NOT NULL,
    asignacion_id BIGINT UNSIGNED NOT NULL,
    token_sha256 BINARY(32) NOT NULL,
    token_base_sha256 BINARY(32) NOT NULL,
    destinatario VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    enviado_por BIGINT UNSIGNED NOT NULL,
    solicitado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    enviado_en DATETIME(6) NULL,
    revocado_en DATETIME(6) NULL,
    estado ENUM('ENVIANDO','ENVIADO','ERROR') NOT NULL DEFAULT 'ENVIANDO',
    UNIQUE KEY uq_resguardo_correo_token (token_sha256),
    KEY ix_resguardo_correo_envios (resguardo_id,asignacion_id,id),
    CONSTRAINT fk_resguardo_correo_confirmacion FOREIGN KEY (resguardo_id,asignacion_id)
        REFERENCES resguardo_confirmaciones(resguardo_id,asignacion_id),
    CONSTRAINT fk_resguardo_correo_actor FOREIGN KEY (enviado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_resguardo_correo_fecha CHECK ((estado='ENVIADO') = (enviado_en IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Registra el cierre de los resguardos que ya tienen todas sus confirmaciones.
UPDATE resguardos d JOIN (
    SELECT a.resguardo_id,MAX(c.confirmada_en) AS cierre
    FROM resguardo_asignaciones a LEFT JOIN resguardo_confirmaciones c
        ON c.resguardo_id=a.resguardo_id AND c.asignacion_id=a.asignacion_id
    GROUP BY a.resguardo_id HAVING COUNT(*)=COUNT(c.confirmada_en)
) firmados ON firmados.resguardo_id=d.id
SET d.firmado_por_enlace_en=firmados.cierre
WHERE d.firmado_por_enlace_en IS NULL;
