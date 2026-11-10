-- Separa los accesorios informados y conserva las observaciones reales.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE equipos ADD COLUMN IF NOT EXISTS accesorios_informados TEXT NULL AFTER observaciones;

START TRANSACTION;
SELECT id FROM tipos_equipo ORDER BY id FOR UPDATE;

SET @eq_notas_importacion = '(?im)^(?:Estado anterior: [0123] [(]sin reinterpretar[)][.]|(?:Equipo adicional informado|IMEI de origen pendiente de verificar|Nombres de red de origen|Asignación pendiente de conciliar):[^\r\n]*|Origen:[ \t]*[^ \t\r\n]+[.]csv[ \t]+fila[ \t]+[0-9]+[^\r\n]*)(?:\r?\n|$)';
SET @eq_notas_prefijo = '(?im)^Observaciones de origen:[ \t]*';

UPDATE equipos
SET accesorios_informados = COALESCE(accesorios_informados, NULLIF(TRIM(SUBSTRING(
      REGEXP_SUBSTR(observaciones, '(?im)^Equipo adicional informado:[^\r\n]*'),
      CHAR_LENGTH('Equipo adicional informado:') + 1
    )), '')),
    observaciones = NULLIF(REGEXP_REPLACE(
      REGEXP_REPLACE(REGEXP_REPLACE(observaciones, @eq_notas_importacion, ''), @eq_notas_prefijo, ''),
      '^[[:space:]]+|[[:space:]]+$', ''
    ), '')
WHERE observaciones REGEXP @eq_notas_importacion OR observaciones REGEXP @eq_notas_prefijo;

SET @eq_notas_depuradas = ROW_COUNT();
INSERT INTO auditoria_eventos (accion, entidad, entidad_id, despues, motivo)
SELECT 'OBSERVACIONES_DEPURADAS', 'migraciones', '007',
  JSON_OBJECT('equipos', @eq_notas_depuradas),
  'Se retiraron las referencias de importación de las observaciones y se separaron los accesorios informados.'
WHERE @eq_notas_depuradas > 0;

COMMIT;
