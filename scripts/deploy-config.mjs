import { writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { custodyMailConfig, newDatabaseEnv, phpConfig } from './php-config.mjs';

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

const second = newDatabaseEnv(process.env);
if (second) {
  let admin = null;
  if (process.env.NEW_ADMIN_PASSWORD) {
    const result = spawnSync(process.env.PHP_BINARY || 'php', ['-r',
      'define("INVENTARIO_BOOTSTRAPPED",true); require "api/private/src/Auth.php"; $password=getenv("NEW_ADMIN_PASSWORD"); if (!Inventory\\validPassword($password)) { exit(2); } echo Inventory\\createPassword($password);'],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding:'utf8' });
    if (result.status === 2) throw new Error('NEW_ADMIN_PASSWORD debe contener entre 8 y 128 caracteres válidos.');
    const hash = result.stdout?.trim();
    if (result.status !== 0 || !hash?.startsWith('$argon2id$')) throw new Error('PHP no pudo generar el hash Argon2id para la cuenta inicial de Base nueva.');
    admin = { username:'admin', hash };
  }
  writeFileSync('dist/api/private/config-nueva.php',
    phpConfig(second,admin), { mode: 0o600 });
  console.log('Configuración privada de Base nueva generada.');
}

const mail = custodyMailConfig(process.env);
if (mail) writeFileSync('dist/api/private/custody-mail.php',mail,{mode:0o600});
