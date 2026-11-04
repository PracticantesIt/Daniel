import { Client } from 'basic-ftp';
import { statSync } from 'node:fs';
import { deployRoot, removeLegacyFiles } from './legacy-files.mjs';

for (const key of ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']) {
  if (!process.env[key]) throw new Error('Falta ' + key + '.');
}
const client = new Client(30000);
try {
  await client.access({ host: process.env.FTP_SERVER, user: process.env.FTP_USERNAME, password: process.env.FTP_PASSWORD,
    secure: true, secureOptions: { rejectUnauthorized: true } });
  await client.cd(deployRoot);
  await removeLegacyFiles(client, { 'index.html': statSync('dist/index.html').size, 'api/index.php': statSync('dist/api/index.php').size });
  console.log('Limpieza del proyecto anterior completada en ' + deployRoot + '/.');
} finally { client.close(); }
