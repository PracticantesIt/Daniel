import { isIP } from 'node:net';

export function ftpOptions(env) {
  for (const key of ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']) {
    if (!env[key]) throw new Error('Falta ' + key + '.');
    if (/[\r\n\0]/.test(env[key])) throw new Error(key + ' contiene caracteres invalidos.');
  }
  const host = env.FTP_SERVER.trim();
  if (!isIP(host) && !/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('FTP_SERVER invalido.');
  return {
    host, user: env.FTP_USERNAME, password: env.FTP_PASSWORD, secure: true,
    // Identidad del servidor aportada por el usuario en srv1290-files.hstgr.io.
    // El FTP usa una IP distinta al servidor web. SNI verifica el certificado
    // de Hostinger sin modificar la IP de conexion ni desactivar TLS.
    secureOptions: { servername: isIP(host) ? 'srv1290.hstgr.io' : host, rejectUnauthorized: true },
  };
}
