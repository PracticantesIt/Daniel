-- Limpieza de datos de prueba de la BASE NUEVA (inventario).
-- Ejecutar UNA sola vez, en phpMyAdmin, sobre la base nueva, con las migraciones 001-024 aplicadas.
-- NO es una migracion: no la agregues a database/migrations ni a la instalacion completa.
--
-- Borra:   equipos, asignaciones, resguardos y firmas, devoluciones, salidas, movimientos,
--          licencias, lineas, conteos fisicos, responsables y toda la auditoria.
-- Conserva: usuarios, roles, areas, ubicaciones, tipos, estados, marcas, modelos, precios,
--          configuraciones, base de conocimiento y preferencias.
-- Despues de correrla, borra tambien los PDF de api/private/documentos-firmados-nueva/ con el
-- Administrador de archivos de hPanel (la base ya no los referencia).
-- Antes de correrla, exporta la base desde phpMyAdmin como respaldo: no se puede deshacer.

SET FOREIGN_KEY_CHECKS = 0;
START TRANSACTION;

DELETE FROM actas_devolucion_correos;
DELETE FROM actas_devolucion_firma_asignaciones;
DELETE FROM actas_devolucion_firmas;
DELETE FROM conteo_lecturas;
DELETE FROM conteos_fisicos;
DELETE FROM resguardo_correos;
DELETE FROM resguardo_confirmaciones;
DELETE FROM resguardo_asignaciones;
DELETE FROM resguardos_firmados;
DELETE FROM resguardos;
DELETE FROM activos_movimientos_evidencias;
DELETE FROM activos_movimientos;
DELETE FROM activos_devoluciones;
DELETE FROM activos_salida_items;
DELETE FROM activos_salidas;
DELETE FROM activos_apoyos;
DELETE FROM activos_control;
DELETE FROM licencia_instalaciones;
DELETE FROM licencia_asignaciones;
DELETE FROM licencia_periodos;
DELETE FROM licencias;
DELETE FROM equipo_componentes;
DELETE FROM equipo_lineas;
DELETE FROM lineas_telefonicas;
DELETE FROM equipo_imeis;
DELETE FROM asignaciones;
DELETE FROM equipos;
UPDATE usuarios SET responsable_id = NULL WHERE responsable_id IS NOT NULL;
DELETE FROM responsables;
DELETE FROM auth_limites;
DELETE FROM auditoria_eventos;

ALTER TABLE actas_devolucion_correos AUTO_INCREMENT = 1;
ALTER TABLE actas_devolucion_firma_asignaciones AUTO_INCREMENT = 1;
ALTER TABLE actas_devolucion_firmas AUTO_INCREMENT = 1;
ALTER TABLE conteo_lecturas AUTO_INCREMENT = 1;
ALTER TABLE conteos_fisicos AUTO_INCREMENT = 1;
ALTER TABLE resguardo_correos AUTO_INCREMENT = 1;
ALTER TABLE resguardo_confirmaciones AUTO_INCREMENT = 1;
ALTER TABLE resguardo_asignaciones AUTO_INCREMENT = 1;
ALTER TABLE resguardos_firmados AUTO_INCREMENT = 1;
ALTER TABLE resguardos AUTO_INCREMENT = 1;
ALTER TABLE activos_movimientos_evidencias AUTO_INCREMENT = 1;
ALTER TABLE activos_movimientos AUTO_INCREMENT = 1;
ALTER TABLE activos_devoluciones AUTO_INCREMENT = 1;
ALTER TABLE activos_salida_items AUTO_INCREMENT = 1;
ALTER TABLE activos_salidas AUTO_INCREMENT = 1;
ALTER TABLE activos_apoyos AUTO_INCREMENT = 1;
ALTER TABLE activos_control AUTO_INCREMENT = 1;
ALTER TABLE licencia_instalaciones AUTO_INCREMENT = 1;
ALTER TABLE licencia_asignaciones AUTO_INCREMENT = 1;
ALTER TABLE licencia_periodos AUTO_INCREMENT = 1;
ALTER TABLE licencias AUTO_INCREMENT = 1;
ALTER TABLE equipo_componentes AUTO_INCREMENT = 1;
ALTER TABLE equipo_lineas AUTO_INCREMENT = 1;
ALTER TABLE lineas_telefonicas AUTO_INCREMENT = 1;
ALTER TABLE equipo_imeis AUTO_INCREMENT = 1;
ALTER TABLE asignaciones AUTO_INCREMENT = 1;
ALTER TABLE equipos AUTO_INCREMENT = 1;
ALTER TABLE responsables AUTO_INCREMENT = 1;
ALTER TABLE auditoria_eventos AUTO_INCREMENT = 1;

INSERT INTO auditoria_eventos (accion, entidad, entidad_id, motivo)
VALUES ('LIMPIEZA_DATOS_PRUEBA', 'base_nueva', NULL, 'Inicio de operacion: se borraron los datos de prueba');

COMMIT;
SET FOREIGN_KEY_CHECKS = 1;

-- Revision (deben dar 0, 0, 0 y 1):
SELECT (SELECT COUNT(*) FROM equipos) AS equipos,
       (SELECT COUNT(*) FROM responsables) AS responsables,
       (SELECT COUNT(*) FROM resguardos) AS resguardos,
       (SELECT COUNT(*) FROM auditoria_eventos) AS auditoria;
