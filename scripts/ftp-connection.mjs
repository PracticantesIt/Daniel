import { isIP } from 'node:net';

export function ftpOptions(env) {
  // GitHub getInput, usado por el deploy anterior, tambien recorta los bordes.
  const values = Object.fromEntries(['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD'].map(key => [key, env[key]?.trim()]));
  for (const key of ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']) {
    if (!values[key]) throw new Error('Falta ' + key + '.');
    if (/[\r\n\0]/.test(values[key])) throw new Error(key + ' contiene caracteres invalidos.');
  }
  const host = values.FTP_SERVER;
  if (!isIP(host) && !/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('FTP_SERVER invalido.');
  return {
    host, user: values.FTP_USERNAME, password: values.FTP_PASSWORD, secure: true,
    // Identidad del servidor aportada por el usuario en srv1290-files.hstgr.io.
    // El FTP usa una IP distinta al servidor web. SNI verifica el certificado
    // de Hostinger sin modificar la IP de conexion ni desactivar TLS.
    secureOptions: { servername: isIP(host) ? 'srv1290.hstgr.io' : host, rejectUnauthorized: true },
  };
}

// Hostinger corta a veces el canal de control por FTPS. Estos fallos se reintentan;
// credenciales rechazadas (530), rutas o verificaciones fallidas se informan de inmediato.
const transientCodes = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'EAI_AGAIN', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH']);
export function transientFtpError(error) {
  if (typeof error?.code === 'number') return error.code >= 400 && error.code < 500;
  if (transientCodes.has(error?.code)) return true;
  return /^Timeout \(|socket hang up|Client is closed|ECONNRESET|ETIMEDOUT/i.test(error?.message ?? '');
}

export async function withFtpRetries(task, { attempts = 3, delays = [15000, 30000], log = console.warn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task(attempt);
    } catch (error) {
      if (attempt >= attempts || !transientFtpError(error)) throw error;
      const pause = delays[Math.min(attempt - 1, delays.length - 1)];
      log('Intento ' + attempt + ' de ' + attempts + ' fallido (' + (error?.message ?? error) + '); reintentando en ' + pause / 1000 + ' s.');
      await wait(pause);
    }
  }
}
