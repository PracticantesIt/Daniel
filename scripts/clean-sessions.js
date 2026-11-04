import { readConfig } from '../server/config.js';
import { createDatabase } from '../server/database.js';
import { createRepository } from '../server/repository.js';
let db;
try {
  db = createDatabase(readConfig().db);
  await createRepository(db).cleanup();
  console.log('Sesiones antiguas y contadores vencidos eliminados.');
} catch (error) {
  console.error('No se pudo realizar la limpieza:', error.code || error.message);
  process.exitCode = 1;
} finally { if (db) await db.close(); }
