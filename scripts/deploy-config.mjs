import { writeFileSync, existsSync } from 'node:fs';
import { phpConfig } from './php-config.mjs';

if (!existsSync('dist/api/private/.htaccess')) throw new Error('Compila primero la aplicacion con npm run build.');
writeFileSync('dist/api/private/config.php', phpConfig(process.env), { mode: 0o600 });
console.log('Configuracion privada PHP generada a partir de GitHub Secrets.');
