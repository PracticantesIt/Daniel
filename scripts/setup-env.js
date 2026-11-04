import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (existsSync('.env')) {
  console.log('.env ya existe. Se conserva sin cambios.');
} else {
  const example = readFileSync('.env.example', 'utf8');
  writeFileSync('.env', example.replace(/^SESSION_SECRET=$/m, 'SESSION_SECRET=' + randomBytes(48).toString('base64url')), { flag: 'wx', mode: 0o600 });
  console.log('.env creado con una clave de sesion aleatoria. Completa DB_HOST, DB_USER, DB_PASS y DB_NAME en VS Code. No compartas ese archivo.');
}
