-- Responsables compartidos. Aplicar después de 011; no depende de 012.
-- Cada responsable conserva una asignación y un resguardo independientes.
-- Seleccionar la base existente en phpMyAdmin y contar con una copia de seguridad.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET SESSION time_zone = '+00:00';

-- El valor 0 solo representa un destino sin persona; los IDs reales son positivos.
ALTER TABLE asignaciones
  ADD COLUMN IF NOT EXISTS responsable_clave BIGINT UNSIGNED
    GENERATED ALWAYS AS (COALESCE(responsable_id, 0)) STORED;
ALTER TABLE asignaciones
  ADD UNIQUE INDEX IF NOT EXISTS uq_equipo_responsable_vigente (equipo_id, responsable_clave, vigente);

-- La vista mantiene una fila por equipo para no duplicar inventarios ni reportes.
-- Las asignaciones completas se consultan por separado.
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_inventario_actual AS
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
LEFT JOIN asignaciones a ON a.id = (
    SELECT a2.id FROM asignaciones a2
    WHERE a2.equipo_id=e.id AND a2.vigente=1
    ORDER BY a2.responsable_id IS NULL,a2.id LIMIT 1
)
LEFT JOIN responsables r ON r.id = a.responsable_id
LEFT JOIN areas ar ON ar.id = a.area_id
LEFT JOIN ubicaciones u ON u.id = a.ubicacion_id;

-- La nueva clave impide duplicar la asignación vigente de la misma persona.
ALTER TABLE asignaciones DROP INDEX IF EXISTS uq_asignacion_vigente;
