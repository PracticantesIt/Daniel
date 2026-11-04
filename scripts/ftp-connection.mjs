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
