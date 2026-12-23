import { cpSync } from 'node:fs';
import path from 'node:path';

const localOnly = new Set(['config.php','config-nueva.php','custody-mail.php','documentos-firmados','documentos-firmados-nueva','respaldos']);
cpSync('api','dist/api',{ recursive:true, filter:file=>!localOnly.has(path.basename(file)) });
console.log('API PHP incluida en dist/api; la configuracion privada se genera por separado.');
