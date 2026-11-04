import path from 'node:path';
import { deployRoot } from './deploy-directory.mjs';

export { deployRoot };
// Archivos comprobados en el commit del proyecto anterior, 4d205bb.
export const legacyFiles = [
  'README.md',
  'db/autenticacion.php', 'db/db_daniel.php', 'db/insertarUsuario.php', 'db/loginUsuario.php',
  'lib/VistaUsuario.php', 'lib/loginUsuario.php',
];

export async function removeLegacyFiles(client, expectedSizes, log = console.log, verifiedRoot = deployRoot) {
  if (path.posix.normalize(await client.pwd()) !== verifiedRoot) throw new Error('La carpeta FTP no coincide con el destino autorizado. No se elimina nada.');
  for (const [file, expectedSize] of Object.entries(expectedSizes)) {
    if (await client.size(file) !== expectedSize) throw new Error('No se ha verificado la publicacion nueva. No se elimina nada.');
  }
  const rootEntries = await client.list();
  const directories = new Map([['.', rootEntries]]);
  const planned = [];
  for (const relative of legacyFiles) {
    const directory = path.posix.dirname(relative);
    if (!directories.has(directory)) {
      const parent = rootEntries.find(entry => entry.name === directory);
      if (!parent) { directories.set(directory, []); }
      else {
        if (!parent.isDirectory || parent.isSymbolicLink) throw new Error('La carpeta antigua no es un directorio normal. No se elimina nada.');
        directories.set(directory, await client.list(directory));
      }
    }
    const entry = directories.get(directory).find(item => item.name === path.posix.basename(relative));
    if (!entry) continue;
    if (!entry.isFile || entry.isSymbolicLink) throw new Error('Un archivo antiguo no es un archivo normal. No se elimina nada.');
    const target = path.posix.resolve(verifiedRoot, relative);
    if (!target.startsWith(verifiedRoot + '/')) throw new Error('Ruta fuera del proyecto.');
    planned.push(target);
  }
  log('Archivos anteriores encontrados en el destino: ' + planned.length);
  for (const target of planned) {
    if (path.posix.normalize(await client.pwd()) !== verifiedRoot) throw new Error('Cambio inesperado de carpeta FTP.');
    await client.remove(target);
    log('Retirado: ' + path.posix.relative(verifiedRoot, target));
  }
  return planned;
}
