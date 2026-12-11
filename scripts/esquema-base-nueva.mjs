import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [database, output] = process.argv.slice(2);
if (!/^u[0-9]+_inventarioIt_n$/i.test(database ?? '') || !output)
  throw new Error('Indica el nombre completo u…_inventarioIt_n y el archivo SQL de salida.');

const folder = fileURLToPath(new URL('../database/migrations/', import.meta.url));
const migrations = readdirSync(folder).sort().filter((file) =>
  /^(00[1-9]|01[0134789]|02[0-3])_.*\.sql$/.test(file));
const schema = migrations.map((file) => {
  let migration = readFileSync(resolve(folder, file), 'utf8').trim();
  // This database has no imported observations, accounts or equipment to reconcile.
  if (file.startsWith('007_')) migration = migration.split(/^START TRANSACTION;/m)[0].trim();
  if (file.startsWith('017_')) migration = migration.split(/^START TRANSACTION;/m)[0].trim();
  return migration.split(/\r?\n/).map((line) => '    ' + line).join('\n');
}).join('\n\n');
const sql = `-- Inventario IT. Abrir ${database} en phpMyAdmin antes de importar.
-- Solo esquema y datos mínimos del sistema. Ejecutar una sola vez.
DELIMITER $$
BEGIN NOT ATOMIC
    IF LOWER(COALESCE(DATABASE(),'')) <> LOWER('${database}')
        OR EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Selecciona la Base nueva completamente vacía.';
    END IF;

${schema}
END$$
DELIMITER ;
`;
writeFileSync(output,sql);
