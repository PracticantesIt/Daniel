import { Client } from 'basic-ftp';
import { statSync } from 'node:fs';
import path from 'node:path';
import { deployRoot, enterDeployDirectory } from './deploy-directory.mjs';
import { ftpOptions, withFtpRetries } from './ftp-connection.mjs';

const expected = ['index.html', '.htaccess', 'api/index.php', 'api/private/.htaccess'];
for (const file of expected) {
  if (!statSync(path.join('dist', file)).isFile()) throw new Error('Compilacion incompleta.');
}
const options = ftpOptions(process.env);
// Cada intento abre una conexion nueva; la subida sobrescribe y puede repetirse completa.
await withFtpRetries(async () => {
  const client = new Client(30000);
  try {
    await client.access(options);
    const verifiedRoot = await enterDeployDirectory(client, true);
    // Establecer protecciones antes de subir codigo o configuracion privada.
    await client.uploadFrom('dist/.htaccess', '.htaccess');
    await client.ensureDir(verifiedRoot + '/api/private');
    await client.uploadFrom('dist/api/private/.htaccess', '.htaccess');
    await client.cd(verifiedRoot);
    // Sobrescribe los archivos compilados; conserva cualquier otro archivo,
    // incluido config.php cuando no se genero por faltar secretos MySQL.
    await client.uploadFromDir('dist');
    for (const file of expected) {
      if (await client.size(file) !== statSync(path.join('dist', file)).size) throw new Error('Verificacion de subida fallida.');
    }
  } finally { client.close(); }
});
console.log('Publicacion FTPS completada y verificada en ' + deployRoot + '/.');
