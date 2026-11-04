import { cpSync } from 'node:fs';
import path from 'node:path';

cpSync('api', 'dist/api', { recursive: true, filter: file => path.basename(file) !== 'config.php' });
console.log('API PHP incluida en dist/api; la configuracion privada se genera por separado.');
