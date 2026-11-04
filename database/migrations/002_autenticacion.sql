-- GRAMMER · Fase 2 · Ejecutar UNA VEZ despues de 001, en la misma base.
-- No volver a importar 001: ya fue importada.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE sesiones_usuario (
  token_hash BINARY(32) PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  creada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ultima_actividad_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  expira_en DATETIME(6) NOT NULL,
  revocada_en DATETIME(6) NULL,
  KEY ix_sesiones_usuario (usuario_id, revocada_en),
  KEY ix_sesiones_expiracion (expira_en),
  CONSTRAINT fk_sesiones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT ck_sesiones_expiracion CHECK (expira_en > creada_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Contadores persistentes, compartidos por todos los procesos Node.js.
-- Solo hashes HMAC de IP/usuario; no se guardan esos valores en claro.
CREATE TABLE auth_limites (
  clave_hash BINARY(32) NOT NULL,
  ventana BIGINT UNSIGNED NOT NULL,
  intentos INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (clave_hash, ventana),
  KEY ix_auth_limites_ventana (ventana)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
