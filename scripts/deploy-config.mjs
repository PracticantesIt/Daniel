import { writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { phpConfig } from './php-config.mjs';

if (!existsSync('dist/api/private/.htaccess')) throw new Error('Compila primero la aplicacion con npm run build.');
const missing = ['DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME'].filter(key => !process.env[key]);
if (missing.length && process.argv.includes('--allow-unconfigured')) {
  console.log('::notice::Se publica la interfaz; configuracion MySQL pendiente: ' + missing.join(', '));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'database_configured=false\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    'La interfaz y la API PHP se publican. El login requiere completar los secretos MySQL. Se conserva cualquier config.php que ya exista en el servidor.\n');
} else {
  writeFileSync('dist/api/private/config.php', phpConfig(process.env), { mode: 0o600 });
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'database_configured=true\n');
  console.log('Configuracion privada PHP generada a partir de GitHub Secrets.');
}
