import { readConfig } from './config.js';
import { createDatabase } from './database.js';
import { createRepository } from './repository.js';
import { createApp } from './app.js';

let db;
try {
  const config = readConfig();
  db = createDatabase(config.db);
  const repository = createRepository(db);
  await repository.ping();
  const app = await createApp({ config, repository });
  const server = app.listen(config.port, config.host, () => {
    console.log('API lista en http://' + config.host + ':' + config.port + config.basePath + 'api/health');
  });
  const cleanup = setInterval(() => {
    repository.cleanup().catch(error => console.error('No se pudo limpiar sesiones:', error.code || 'DATABASE_ERROR'));
  }, 3600000);
  cleanup.unref();
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(cleanup);
    server.close(async () => { await db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  console.error('No se pudo iniciar la API:', error.code || error.message);
  console.error('Revisa .env y confirma la importacion de 002_autenticacion.sql.');
  if (db) await db.close();
  process.exitCode = 1;
}
