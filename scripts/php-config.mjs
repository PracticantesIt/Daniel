import { randomBytes } from 'node:crypto';

// Hash publico de una frase ficticia, usado solo para igualar el trabajo del login fallido.
export const dummyHash = '$argon2id$v=19$m=65536,t=3,p=1$DwF49D5/IJW74aub2YPjoA$L9bEx0FlOc64NsVv4Ja9igZVFeMOZsUV3HauwPVOhJE';

export function phpConfig(env) {
  for (const key of ['DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME']) {
    if (!env[key]) throw new Error(`Falta el secreto ${key}.`);
  }
  const base = env.APP_BASE_PATH || '/Daniel/inventarioIt/';
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error('APP_BASE_PATH invalido.');
  const production = env.NODE_ENV !== 'development';
  const origin = env.APP_ORIGIN || null;
  if (origin) {
    const url = new URL(origin);
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) throw new Error('APP_ORIGIN invalido.');
  }
  const secret = env.SESSION_SECRET || randomBytes(48).toString('base64url');
  if (secret.length < 48) throw new Error('SESSION_SECRET debe tener al menos 48 caracteres.');
  const port = Number(env.DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DB_PORT invalido.');
  if (/[;\0]/.test(env.DB_HOST + env.DB_NAME)) throw new Error('DB_HOST o DB_NAME invalido.');
  const config = { production, origin, base_path: base, session_secret: secret, dummy_hash: dummyHash,
    db: { host: env.DB_HOST, port, user: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME,
      ssl: env.DB_SSL === 'true', ssl_ca: env.DB_SSL_CA || null } };
  // Base64 evita que comillas o saltos de linea del secreto generen codigo PHP.
  // No es cifrado: este archivo se protege con PHP, .htaccess y exclusion de Git.
  const data = Buffer.from(JSON.stringify(config)).toString('base64');
  return `<?php\ndeclare(strict_types=1);\nif (!defined('INVENTARIO_BOOTSTRAPPED')) { http_response_code(404); exit; }\nreturn json_decode(base64_decode('${data}'), true, 512, JSON_THROW_ON_ERROR);\n`;
}
