-- Conteo físico: cada conteo compara lo registrado contra lo encontrado con el QR de la etiqueta.
CREATE TABLE IF NOT EXISTS conteos_fisicos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    area_id BIGINT UNSIGNED NULL,
    creado_por BIGINT UNSIGNED NOT NULL,
    creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    cerrado_por BIGINT UNSIGNED NULL,
    cerrado_en DATETIME(6) NULL,
    esperados INT UNSIGNED NULL,
    encontrados INT UNSIGNED NULL,
    faltantes JSON NULL,
    KEY ix_conteo_creado (creado_en),
    CONSTRAINT fk_conteo_area FOREIGN KEY (area_id) REFERENCES areas(id),
    CONSTRAINT fk_conteo_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
    CONSTRAINT fk_conteo_cierre FOREIGN KEY (cerrado_por) REFERENCES usuarios(id),
    CONSTRAINT ck_conteo_cierre CHECK ((cerrado_en IS NULL) = (cerrado_por IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conteo_lecturas (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    conteo_id BIGINT UNSIGNED NOT NULL,
    equipo_id BIGINT UNSIGNED NOT NULL,
    esperado BOOLEAN NOT NULL,
    leido_por BIGINT UNSIGNED NOT NULL,
    leido_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE KEY uq_conteo_equipo (conteo_id,equipo_id),
    CONSTRAINT fk_lectura_conteo FOREIGN KEY (conteo_id) REFERENCES conteos_fisicos(id),
    CONSTRAINT fk_lectura_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
    CONSTRAINT fk_lectura_actor FOREIGN KEY (leido_por) REFERENCES usuarios(id),
    CONSTRAINT ck_lectura_esperado CHECK (esperado IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
