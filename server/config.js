import 'dotenv/config';

export function readConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const origin = env.APP_ORIGIN || 'http://localhost:5173';
  const parsed = new URL(origin);
  if (parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('APP_ORIGIN debe contener solo protocolo y dominio, sin ruta ni barra final.');
  }
  if (production && parsed.protocol !== 'https:') throw new Error('Produccion requiere HTTPS.');
  const basePath = env.APP_BASE_PATH || '/Daniel/inventarioIt/';
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(basePath)) throw new Error('APP_BASE_PATH debe empezar y terminar con /.');
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 48) {
    throw new Error('Configura SESSION_SECRET con al menos 48 caracteres aleatorios.');
  }
  const port = Number(env.PORT || 3001);
  const dbPort = Number(env.DB_PORT || 3306);
  if (![port, dbPort].every(n => Number.isInteger(n) && n > 0 && n <= 65535)) throw new Error('Puerto invalido.');
  if (!env.DB_HOST || !env.DB_USER || !env.DB_NAME || !env.DB_PASS) {
    throw new Error('Faltan DB_HOST, DB_USER, DB_PASS o DB_NAME en el entorno privado.');
  }
  if (!['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST) && env.DB_SSL !== 'true') {
    throw new Error('Una conexion remota a la base requiere DB_SSL=true y un certificado valido, o un tunel privado hacia localhost.');
  }
  return {
    production, origin, basePath, port,
    host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    sessionSecret: env.SESSION_SECRET,
    // Lista explicita de IP/subredes; no confiar indiscriminadamente en X-Forwarded-For.
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY.split(',').map(v => v.trim()) : false,
    cookieName: production ? '__Secure-grammer_session' : 'grammer_session',
    sessionHours: 8,
    idleMinutes: 30,
    db: { host: env.DB_HOST, port: dbPort, user: env.DB_USER, password: env.DB_PASS,
      database: env.DB_NAME, ssl: env.DB_SSL === 'true', ca: env.DB_SSL_CA || null },
  };
}
