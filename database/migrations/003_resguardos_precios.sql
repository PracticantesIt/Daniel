-- Migración aditiva. Ejecutar una vez después de 001 y 002, en la base del inventario.
-- Conserva equipos, catálogos, usuarios, asignaciones y auditoría existentes.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

CREATE TABLE precios_modelo (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  modelo_id BIGINT UNSIGNED NOT NULL,
  etiqueta VARCHAR(100) NOT NULL,
  monto DECIMAL(12,2) NOT NULL,
  moneda CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'MXN',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_precio_modelo (modelo_id, moneda, monto, etiqueta),
  KEY ix_precios_activos (modelo_id, activo),
  CONSTRAINT fk_precios_modelo FOREIGN KEY (modelo_id) REFERENCES modelos(id),
  CONSTRAINT fk_precios_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_precio_monto CHECK (monto >= 0),
  CONSTRAINT ck_precio_moneda CHECK (moneda = 'MXN'),
  CONSTRAINT ck_precio_activo CHECK (activo IN (0,1)),
  CONSTRAINT ck_precio_etiqueta CHECK (CHAR_LENGTH(TRIM(etiqueta)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE resguardos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  equipo_id BIGINT UNSIGNED NOT NULL,
  modelo_id BIGINT UNSIGNED NOT NULL,
  modelo_texto VARCHAR(150) NOT NULL,
  fecha DATE NOT NULL,
  precio_id BIGINT UNSIGNED NULL,
  precio_mxn DECIMAL(12,2) NOT NULL,
  plantilla_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  archivo_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  archivo MEDIUMBLOB NOT NULL,
  generado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY ix_resguardos_equipo_fecha (equipo_id, creado_en),
  CONSTRAINT fk_resguardo_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
  CONSTRAINT fk_resguardo_modelo FOREIGN KEY (modelo_id) REFERENCES modelos(id),
  CONSTRAINT fk_resguardo_precio FOREIGN KEY (precio_id) REFERENCES precios_modelo(id),
  CONSTRAINT fk_resguardo_autor FOREIGN KEY (generado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_resguardo_precio CHECK (precio_mxn >= 0),
  CONSTRAINT ck_resguardo_archivo CHECK (OCTET_LENGTH(archivo) BETWEEN 1 AND 2097152)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Único precio de referencia conocido: el del Word proporcionado por el usuario.
INSERT INTO precios_modelo (modelo_id, etiqueta, monto, creado_por)
SELECT m.id, 'Referencia de resguardo', 6999.00, u.id
FROM modelos m JOIN tipos_equipo t ON t.id=m.tipo_equipo_id
JOIN (SELECT u.id FROM usuarios u JOIN usuario_roles ur ON ur.usuario_id=u.id
      JOIN roles r ON r.id=ur.rol_id WHERE r.codigo='ADMIN' ORDER BY u.id LIMIT 1) u
WHERE t.codigo='TELEFONO' AND UPPER(TRIM(m.nombre))='IPHONE 11';
