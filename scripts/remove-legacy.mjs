import { Client } from 'basic-ftp';
import { statSync } from 'node:fs';
import { deployRoot, removeLegacyFiles } from './legacy-files.mjs';
import { ftpOptions } from './ftp-connection.mjs';

for (const key of ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']) {
  if (!process.env[key]) throw new Error('Falta ' + key + '.');
}
const client = new Client(30000);
try {
  await client.access(ftpOptions(process.env));
  await client.cd(deployRoot);
  await removeLegacyFiles(client, { 'index.html': statSync('dist/index.html').size, 'api/index.php': statSync('dist/api/index.php').size });
  console.log('Limpieza del proyecto anterior completada en ' + deployRoot + '/.');
} finally { client.close(); }
