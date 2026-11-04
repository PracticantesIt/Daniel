import { readConfig } from '../server/config.js';
import { createDatabase } from '../server/database.js';
import { createRepository } from '../server/repository.js';
let db;
try {
  const config = readConfig();
  db = createDatabase(config.db);
  await createRepository(db).ping();
  await db.withConnection(async c => {
    const [rows] = await c.query('SELECT VERSION() AS version, DATABASE() AS base_actual');
    const [tables] = await c.query("SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'");
    const [tls] = await c.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    console.log('Conexion correcta. Base:', rows[0].base_actual);
    console.log('Motor:', rows[0].version, '| Tablas:', tables[0].total);
    console.log('TLS:', tls[0]?.Value ? 'activo' : 'sin TLS; comprueba que la conexion sea local o mediante un tunel privado');
    console.log('La fase 2 requiere 23 tablas: las 21 originales y las 2 de autenticacion.');
  });
} catch (error) {
  console.error('No se pudo verificar la base:', error.code || error.message);
  const hints = {
    ER_ACCESS_DENIED_ERROR: 'Revisa el usuario MySQL, su contraseña y el acceso de ese usuario a esta base. No son las credenciales de FTP ni de hPanel.',
    ER_BAD_DB_ERROR: 'Revisa DB_NAME, incluyendo el prefijo y las mayusculas del nombre.',
    ER_NO_SUCH_TABLE: 'La conexion llego al servidor, pero falta una tabla de autenticacion. Confirma la base y las migraciones importadas antes de importar algo otra vez.',
    ENOTFOUND: 'DB_HOST debe ser el hostname MySQL de hPanel, sin https:// ni rutas; no uses la URL de phpMyAdmin.',
    ECONNREFUSED: 'Revisa servidor y puerto. Desde tu PC, 127.0.0.1 apunta a tu PC; solo usalo para una base local o un tunel privado.',
    ETIMEDOUT: 'Revisa el hostname remoto, el puerto y la IP autorizada en MySQL remoto de Hostinger. La red corporativa tambien puede limitar conexiones salientes.',
    HANDSHAKE_NO_SSL_SUPPORT: 'El servidor no ofrece TLS en esta conexion. Usa un tunel privado autorizado o ejecuta el backend junto a la base en Hostinger.',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Configura DB_SSL_CA con la CA facilitada por el proveedor. No desactives la validacion del certificado.',
    SELF_SIGNED_CERT_IN_CHAIN: 'Configura DB_SSL_CA con una CA de confianza facilitada por el proveedor.',
  };
  if (hints[error.code]) console.error(hints[error.code]);
  process.exitCode = 1;
} finally { if (db) await db.close(); }
