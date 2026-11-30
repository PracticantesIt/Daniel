CREATE TABLE IF NOT EXISTS activos_movimientos_evidencias (
  movimiento_id BIGINT UNSIGNED PRIMARY KEY,
  sha256 BINARY(32) NOT NULL,
  tamano INT UNSIGNED NOT NULL,
  archivo MEDIUMBLOB NOT NULL,
  cargado_por BIGINT UNSIGNED NOT NULL,
  cargado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT fk_evi_mov FOREIGN KEY (movimiento_id) REFERENCES activos_movimientos(id),
  CONSTRAINT fk_evi_usuario FOREIGN KEY (cargado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;
