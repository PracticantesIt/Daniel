-- Ampliación compatible: conserva los importes y documentos existentes sin convertir moneda.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE precios_modelo DROP CONSTRAINT ck_precio_moneda,
  ADD CONSTRAINT ck_precio_moneda CHECK (moneda IN ('MXN','USD'));
ALTER TABLE resguardos
  MODIFY precio_mxn DECIMAL(12,2) NULL COMMENT 'Importe histórico en MXN, se conserva para compatibilidad.',
  ADD precio_monto DECIMAL(12,2) NULL AFTER precio_mxn,
  ADD moneda CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'MXN' AFTER precio_monto,
  ADD datos_equipo JSON NULL AFTER moneda,
  ADD CONSTRAINT ck_resguardo_importe CHECK (
    COALESCE(precio_monto,precio_mxn) IS NOT NULL AND COALESCE(precio_monto,precio_mxn)>=0
    AND (precio_monto IS NULL OR precio_mxn IS NULL OR precio_monto=precio_mxn)
    AND (moneda='MXN' OR precio_mxn IS NULL)),
  ADD CONSTRAINT ck_resguardo_moneda CHECK (moneda IN ('MXN','USD'));
