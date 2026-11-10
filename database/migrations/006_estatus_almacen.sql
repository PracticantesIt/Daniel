-- Agrega el estatus de almacén al catálogo.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO estados_equipo (codigo, nombre)
VALUES ('ALMACEN', 'Almacén')
ON DUPLICATE KEY UPDATE id = id;
