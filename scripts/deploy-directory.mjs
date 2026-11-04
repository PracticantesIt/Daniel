import path from 'node:path';

export const deployRoot = '/public_html/Daniel/inventarioIt';

export async function enterDeployDirectory(client, create = false) {
  // Hostinger resuelve /public_html a /domains/<sitio>/public_html.
  // Derivar el destino desde esa raiz comprobada evita asumir un dominio.
  await client.cd('/public_html');
  const publicRoot = path.posix.normalize(await client.pwd());
  if (!publicRoot.startsWith('/') || path.posix.basename(publicRoot) !== 'public_html') {
    throw new Error('No se pudo verificar la raiz public_html del hosting.');
  }
  const expected = path.posix.join(publicRoot, 'Daniel', 'inventarioIt');
  if (create) await client.ensureDir(deployRoot);
  else await client.cd(deployRoot);
  if (path.posix.normalize(await client.pwd()) !== expected) {
    throw new Error('El destino FTP no coincide con la carpeta autorizada.');
  }
  return expected;
}
