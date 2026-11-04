import { Client } from 'basic-ftp';
import { statSync } from 'node:fs';
import path from 'node:path';
import { deployRoot } from './legacy-files.mjs';
import { ftpOptions } from './ftp-connection.mjs';

const expected = ['index.html', '.htaccess', 'api/index.php', 'api/private/.htaccess'];
for (const file of expected) {
  if (!statSync(path.join('dist', file)).isFile()) throw new Error('Compilacion incompleta.');
}
const client = new Client(30000);
try {
  await client.access(ftpOptions(process.env));
  await client.ensureDir(deployRoot);
  if (path.posix.normalize(await client.pwd()) !== deployRoot) throw new Error('El destino FTP no coincide con la carpeta autorizada.');
  // Establecer protecciones antes de subir codigo o configuracion privada.
  await client.uploadFrom('dist/.htaccess', '.htaccess');
  await client.ensureDir(deployRoot + '/api/private');
  await client.uploadFrom('dist/api/private/.htaccess', '.htaccess');
  await client.cd(deployRoot);
  // Sobrescribe los archivos compilados; conserva cualquier otro archivo,
  // incluido config.php cuando no se genero por faltar secretos MySQL.
  await client.uploadFromDir('dist');
  for (const file of expected) {
    if (await client.size(file) !== statSync(path.join('dist', file)).size) throw new Error('Verificacion de subida fallida.');
  }
  console.log('Publicacion FTPS completada y verificada en ' + deployRoot + '/.');
} finally { client.close(); }
