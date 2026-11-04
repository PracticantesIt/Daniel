import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const site = 'https://grammermx.com/Daniel/';
const expected = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const asset = expected.match(/src="(\/Daniel\/assets\/[^"<>]+\.js)"/)?.[1];
if (!asset) throw new Error('La compilacion no contiene el JavaScript esperado para /Daniel/.');

let verified = false;
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const response = await fetch(`${site}?deploy=${Date.now()}`, {
      signal: AbortSignal.timeout(15000), headers: { 'Cache-Control': 'no-cache' },
    });
    const html = await response.text();
    if (!response.ok || !html.includes(asset)) {
      throw new Error(`La pagina aun no contiene esta compilacion (HTTP ${response.status}).`);
    }
    const js = await fetch(new URL(asset, site), { signal: AbortSignal.timeout(15000) });
    if (!js.ok || !/javascript/i.test(js.headers.get('content-type') || '')) {
      throw new Error(`El archivo JavaScript no esta disponible (HTTP ${js.status}).`);
    }
    await js.body?.cancel();
    console.log(`Interfaz verificada: ${site}`);
    verified = true;
    break;
  } catch (error) {
    console.error(`Verificacion ${attempt}/3: ${error.message}`);
    if (attempt < 3) await delay(5000);
  }
}
if (!verified) process.exitCode = 1;
