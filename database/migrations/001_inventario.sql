-- GRAMMER | Inventario IT | Fase 1 | Migracion inicial 001
-- Destino confirmado: MariaDB 11.8.9. Motor InnoDB, texto utf8mb4, fechas UTC.
-- Seleccionar la base existente en phpMyAdmin antes de importar.
-- Ejecutar UNA SOLA VEZ sobre una base vacia. No elimina ni reemplaza tablas.
-- El DDL hace commits implicitos: no se puede deshacer toda la importacion con ROLLBACK.
-- No incluye usuarios, contrasenas, triggers ni el servicio de upsert.
-- Por omision, las FK usan RESTRICT en borrado/actualizacion: preservar historia.

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

-- 1. Organizacion y destinatarios de equipos.
CREATE TABLE areas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(30) NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_areas_codigo (codigo),
  CONSTRAINT ck_areas_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ubicaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(40) NOT NULL,
  nombre VARCHAR(160) NOT NULL,
  descripcion VARCHAR(255) NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_ubicaciones_codigo (codigo),
  CONSTRAINT ck_ubicaciones_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Incluye personas y puestos compartidos (ej.: una estacion de produccion).
-- El nombre no es UNIQUE: puede haber homonimos. El codigo interno si lo es.
CREATE TABLE responsables (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(50) NOT NULL,
  tipo VARCHAR(15) NOT NULL DEFAULT 'PERSONA',
  nombre VARCHAR(180) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_responsables_codigo (codigo),
  KEY ix_responsables_nombre (nombre),
  CONSTRAINT ck_responsables_tipo CHECK (tipo IN ('PERSONA','PUESTO','AREA')),
  CONSTRAINT ck_responsables_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Cuentas de acceso: independientes de quienes reciben los equipos.
-- password_hash: cadena PHC de Argon2id generada por la aplicacion; nunca texto plano.
CREATE TABLE usuarios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  responsable_id BIGINT UNSIGNED NULL,
  nombre_usuario VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  correo VARCHAR(254) NULL,
  password_hash VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  bloqueado_hasta DATETIME(6) NULL,
  password_actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ultimo_acceso_en DATETIME(6) NULL,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_usuarios_nombre (nombre_usuario),
  UNIQUE KEY uq_usuarios_correo (correo),
  UNIQUE KEY uq_usuarios_responsable (responsable_id),
  CONSTRAINT fk_usuarios_responsable FOREIGN KEY (responsable_id) REFERENCES responsables(id),
  CONSTRAINT ck_usuarios_nombre CHECK (nombre_usuario REGEXP '^[A-Za-z0-9._-]+$'),
  CONSTRAINT ck_usuarios_hash CHECK (CHAR_LENGTH(password_hash) > 0),
  CONSTRAINT ck_usuarios_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE roles (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(30) NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  UNIQUE KEY uq_roles_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE usuario_roles (
  usuario_id BIGINT UNSIGNED NOT NULL,
  rol_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (usuario_id, rol_id),
  CONSTRAINT fk_ur_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_ur_rol FOREIGN KEY (rol_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Catalogos. El tipo y la marca se obtienen desde el modelo.
CREATE TABLE tipos_equipo (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(20) NOT NULL,
  nombre VARCHAR(60) NOT NULL,
  UNIQUE KEY uq_tipos_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE marcas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  UNIQUE KEY uq_marcas_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE modelos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tipo_equipo_id SMALLINT UNSIGNED NOT NULL,
  marca_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_modelos_tipo_marca_nombre (tipo_equipo_id, marca_id, nombre),
  CONSTRAINT fk_modelos_tipo FOREIGN KEY (tipo_equipo_id) REFERENCES tipos_equipo(id),
  CONSTRAINT fk_modelos_marca FOREIGN KEY (marca_id) REFERENCES marcas(id),
  CONSTRAINT ck_modelos_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Estado operativo; ASIGNADO se deriva de la asignacion vigente, no se duplica.
CREATE TABLE estados_equipo (
  id SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(30) NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  UNIQUE KEY uq_estados_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Una fila por unidad fisica, en los cuatro modulos.
-- numero_serie es unico GLOBALMENTE, sin distinguir mayusculas/minusculas.
-- Ausencia de serial: NULL. Nunca '', 'N/A' ni un identificador inventado.
CREATE TABLE equipos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo_inventario VARCHAR(50) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  numero_serie VARCHAR(100) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  modelo_id BIGINT UNSIGNED NOT NULL,
  estado_id SMALLINT UNSIGNED NOT NULL,
  nombre_equipo VARCHAR(100) NULL,
  descripcion VARCHAR(255) NULL,
  observaciones TEXT NULL,
  creado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_equipos_codigo (codigo_inventario),
  UNIQUE KEY uq_equipos_serie (numero_serie),
  KEY ix_equipos_nombre (nombre_equipo),
  CONSTRAINT fk_equipos_modelo FOREIGN KEY (modelo_id) REFERENCES modelos(id),
  CONSTRAINT fk_equipos_estado FOREIGN KEY (estado_id) REFERENCES estados_equipo(id),
  CONSTRAINT fk_equipos_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_equipos_codigo CHECK (
    CHAR_LENGTH(codigo_inventario) > 0 AND codigo_inventario NOT REGEXP '[[:space:]]'
  ),
  CONSTRAINT ck_equipos_serie CHECK (
    numero_serie IS NULL OR
    (CHAR_LENGTH(numero_serie) > 0 AND numero_serie NOT REGEXP '[[:space:]]')
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Admite mas de un IMEI (dual SIM) con unicidad global entre todas las ranuras.
-- Un PK es tambien UNIQUE y NOT NULL. Los IMEI se almacenan como texto.
CREATE TABLE equipo_imeis (
  imei VARCHAR(15) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  equipo_id BIGINT UNSIGNED NOT NULL,
  ranura TINYINT UNSIGNED NOT NULL DEFAULT 1,
  UNIQUE KEY uq_imei_equipo_ranura (equipo_id, ranura),
  CONSTRAINT fk_imei_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
  CONSTRAINT ck_imei_formato CHECK (imei REGEXP '^[0-9]{15}$'),
  CONSTRAINT ck_imei_ranura CHECK (ranura > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Historia de custodia, area y ubicacion.
-- Una fila abierta por equipo; responsable NULL representa custodia sin persona,
-- por ejemplo almacen IT. Area y ubicacion siguen siendo obligatorias.
-- Los periodos se interpretan como [iniciada_en, finalizada_en).
CREATE TABLE asignaciones (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  equipo_id BIGINT UNSIGNED NOT NULL,
  responsable_id BIGINT UNSIGNED NULL,
  area_id BIGINT UNSIGNED NOT NULL,
  ubicacion_id BIGINT UNSIGNED NOT NULL,
  iniciada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  finalizada_en DATETIME(6) NULL,
  vigente TINYINT GENERATED ALWAYS AS
    (CASE WHEN finalizada_en IS NULL THEN 1 ELSE NULL END) STORED,
  entregado_por BIGINT UNSIGNED NOT NULL,
  cerrado_por BIGINT UNSIGNED NULL,
  observaciones TEXT NULL,
  UNIQUE KEY uq_asignacion_vigente (equipo_id, vigente),
  KEY ix_asignaciones_historia (equipo_id, iniciada_en),
  KEY ix_asignaciones_responsable (responsable_id, vigente),
  CONSTRAINT fk_asig_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
  CONSTRAINT fk_asig_responsable FOREIGN KEY (responsable_id) REFERENCES responsables(id),
  CONSTRAINT fk_asig_area FOREIGN KEY (area_id) REFERENCES areas(id),
  CONSTRAINT fk_asig_ubicacion FOREIGN KEY (ubicacion_id) REFERENCES ubicaciones(id),
  CONSTRAINT fk_asig_entrega FOREIGN KEY (entregado_por) REFERENCES usuarios(id),
  CONSTRAINT fk_asig_cierre FOREIGN KEY (cerrado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_asig_fechas CHECK (finalizada_en IS NULL OR finalizada_en >= iniciada_en),
  CONSTRAINT ck_asig_cierre CHECK (
    (finalizada_en IS NULL AND cerrado_por IS NULL) OR
    (finalizada_en IS NOT NULL AND cerrado_por IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. El numero telefonico pertenece a una linea, no identifica el aparato.
CREATE TABLE lineas_telefonicas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  numero_e164 VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_lineas_numero (numero_e164),
  CONSTRAINT ck_lineas_numero CHECK (numero_e164 REGEXP '^[+][1-9][0-9]{1,14}$'),
  CONSTRAINT ck_lineas_activo CHECK (activo IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE equipo_lineas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  equipo_id BIGINT UNSIGNED NOT NULL,
  linea_id BIGINT UNSIGNED NOT NULL,
  ranura TINYINT UNSIGNED NOT NULL DEFAULT 1,
  iniciada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  finalizada_en DATETIME(6) NULL,
  vigente TINYINT GENERATED ALWAYS AS
    (CASE WHEN finalizada_en IS NULL THEN 1 ELSE NULL END) STORED,
  creado_por BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_linea_vigente (linea_id, vigente),
  UNIQUE KEY uq_equipo_linea_ranura (equipo_id, ranura, vigente),
  KEY ix_equipo_lineas_historia (equipo_id, iniciada_en),
  CONSTRAINT fk_el_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
  CONSTRAINT fk_el_linea FOREIGN KEY (linea_id) REFERENCES lineas_telefonicas(id),
  CONSTRAINT fk_el_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_el_ranura CHECK (ranura > 0),
  CONSTRAINT ck_el_fechas CHECK (finalizada_en IS NULL OR finalizada_en >= iniciada_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Accesorios: monitor, dock, etc. son equipos tipo OTRO, no una lista en texto.
-- Esta relacion expresa pertenencia a un conjunto, no hereda asignaciones.
CREATE TABLE equipo_componentes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  equipo_padre_id BIGINT UNSIGNED NOT NULL,
  equipo_hijo_id BIGINT UNSIGNED NOT NULL,
  iniciada_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  finalizada_en DATETIME(6) NULL,
  vigente TINYINT GENERATED ALWAYS AS
    (CASE WHEN finalizada_en IS NULL THEN 1 ELSE NULL END) STORED,
  creado_por BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_componente_vigente (equipo_hijo_id, vigente),
  KEY ix_componentes_padre (equipo_padre_id, vigente),
  CONSTRAINT fk_ec_padre FOREIGN KEY (equipo_padre_id) REFERENCES equipos(id),
  CONSTRAINT fk_ec_hijo FOREIGN KEY (equipo_hijo_id) REFERENCES equipos(id),
  CONSTRAINT fk_ec_creador FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_ec_distintos CHECK (equipo_padre_id <> equipo_hijo_id),
  CONSTRAINT ck_ec_fechas CHECK (finalizada_en IS NULL OR finalizada_en >= iniciada_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Auditoria. La API escribira el evento en la MISMA transaccion del cambio.
-- Solo INSERT/SELECT para la cuenta de ejecucion sobre esta tabla.
-- Nunca registrar password_hash, passwords, tokens ni secretos en JSON.
CREATE TABLE auditoria_eventos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_usuario_id BIGINT UNSIGNED NULL,
  equipo_id BIGINT UNSIGNED NULL,
  accion VARCHAR(50) NOT NULL,
  entidad VARCHAR(64) NOT NULL,
  entidad_id VARCHAR(64) NULL,
  antes JSON NULL,
  despues JSON NULL,
  motivo VARCHAR(255) NULL,
  solicitud_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ocurrido_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY ix_auditoria_fecha (ocurrido_en, id),
  KEY ix_auditoria_equipo (equipo_id, ocurrido_en),
  KEY ix_auditoria_entidad (entidad, entidad_id, ocurrido_en),
  KEY ix_auditoria_actor (actor_usuario_id, ocurrido_en),
  CONSTRAINT fk_auditoria_actor FOREIGN KEY (actor_usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_auditoria_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Configuracion sin secretos. Los catalogos NO se guardan en este JSON.
CREATE TABLE configuraciones (
  clave VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  valor JSON NOT NULL,
  descripcion VARCHAR(255) NULL,
  actualizado_por BIGINT UNSIGNED NOT NULL,
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CONSTRAINT fk_config_editor FOREIGN KEY (actualizado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE preferencias_usuario (
  usuario_id BIGINT UNSIGNED NOT NULL,
  clave VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  valor JSON NOT NULL,
  PRIMARY KEY (usuario_id, clave),
  CONSTRAINT fk_preferencias_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Base de conocimiento documental (ademas de los catalogos de la app Java).
CREATE TABLE categorias_conocimiento (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  UNIQUE KEY uq_categorias_conocimiento (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE articulos_conocimiento (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  categoria_id BIGINT UNSIGNED NOT NULL,
  titulo VARCHAR(200) NOT NULL,
  slug VARCHAR(180) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  contenido_markdown MEDIUMTEXT NOT NULL,
  estado VARCHAR(15) NOT NULL DEFAULT 'BORRADOR',
  creado_por BIGINT UNSIGNED NOT NULL,
  actualizado_por BIGINT UNSIGNED NOT NULL,
  creado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  actualizado_en DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_articulos_slug (slug),
  KEY ix_articulos_categoria_estado (categoria_id, estado),
  CONSTRAINT fk_articulos_categoria FOREIGN KEY (categoria_id) REFERENCES categorias_conocimiento(id),
  CONSTRAINT fk_articulos_autor FOREIGN KEY (creado_por) REFERENCES usuarios(id),
  CONSTRAINT fk_articulos_editor FOREIGN KEY (actualizado_por) REFERENCES usuarios(id),
  CONSTRAINT ck_articulos_estado CHECK (estado IN ('BORRADOR','PUBLICADO','ARCHIVADO'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Vista de consulta: una fila por equipo; incluye equipos sin asignacion.
-- Los IMEI, lineas y componentes se consultan aparte para evitar multiplicar filas.
CREATE SQL SECURITY INVOKER VIEW v_inventario_actual AS
SELECT e.id, e.codigo_inventario, e.numero_serie, e.nombre_equipo,
       t.codigo AS tipo, ma.nombre AS marca, m.nombre AS modelo,
       es.codigo AS estado_operativo,
       a.id AS asignacion_id, a.responsable_id, r.nombre AS responsable,
       a.area_id, ar.nombre AS area, a.ubicacion_id, u.nombre AS ubicacion,
       CASE WHEN a.id IS NULL THEN 'SIN_DESTINO'
            WHEN a.responsable_id IS NULL THEN 'SIN_ASIGNAR'
            ELSE 'ASIGNADO' END AS estado_asignacion,
       e.observaciones, e.creado_en, e.actualizado_en
FROM equipos e
JOIN modelos m ON m.id = e.modelo_id
JOIN tipos_equipo t ON t.id = m.tipo_equipo_id
JOIN marcas ma ON ma.id = m.marca_id
JOIN estados_equipo es ON es.id = e.estado_id
LEFT JOIN asignaciones a ON a.equipo_id = e.id AND a.vigente = 1
LEFT JOIN responsables r ON r.id = a.responsable_id
LEFT JOIN areas ar ON ar.id = a.area_id
LEFT JOIN ubicaciones u ON u.id = a.ubicacion_id;

-- 12. Datos iniciales: no hay cuentas ni claves predeterminadas.
INSERT INTO tipos_equipo (codigo, nombre) VALUES
  ('LAPTOP','Laptop'), ('PC','PC'), ('TELEFONO','Telefono'), ('OTRO','Otros');

INSERT INTO estados_equipo (codigo, nombre) VALUES
  ('OPERATIVO','Operativo'), ('MANTENIMIENTO','En mantenimiento'),
  ('DANADO','Danado'), ('EXTRAVIADO','Extraviado'), ('BAJA','Baja definitiva');

INSERT INTO roles (codigo, nombre) VALUES
  ('ADMIN','Administrador'), ('TECNICO','Tecnico de inventario'), ('LECTOR','Solo lectura');

-- Las reglas de upsert, permisos, bajas y cierre de periodos requieren el backend.
-- No se crea una cuenta ADMIN hasta poder producir un hash Argon2id en la fase 2.
