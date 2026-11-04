import { Client } from 'basic-ftp';
import { statSync } from 'node:fs';
import { deployRoot, removeLegacyFiles } from './legacy-files.mjs';
import { ftpOptions } from './ftp-connection.mjs';
import { enterDeployDirectory } from './deploy-directory.mjs';

for (const key of ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']) {
  if (!process.env[key]) throw new Error('Falta ' + key + '.');
}
const client = new Client(30000);
try {
  await client.access(ftpOptions(process.env));
  const verifiedRoot = await enterDeployDirectory(client);
  await removeLegacyFiles(client, { 'index.html': statSync('dist/index.html').size, 'api/index.php': statSync('dist/api/index.php').size }, console.log, verifiedRoot);
  console.log('Limpieza del proyecto anterior completada en ' + deployRoot + '/.');
} finally { client.close(); }
