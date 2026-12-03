import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { LabelView } from '../client/src/modules/equipment/LabelView';
import { labelQrUrl, parseLabelQr } from '../client/src/shared/labelQr';
import { entityId } from '../client/src/shared/types';
import type { LineLabel } from '../client/src/shared/equipmentLabel';

const label: LineLabel = {
  kind: 'line', id: entityId('18446744073709551615'), responsible: 'Responsable', area: 'IT', model: 'Equipo', line: '', serial: '',
};
const appUrl = 'https://grammermx.com/Daniel/inventarioIt/';

test('QR: enlace web con ID exacto y credenciales Unicode recuperables desde el fragmento', () => {
  const unlock = { username: 'DOMINIO\\josé/qa+it@ejemplo.mx', password: '  Pruebá^~!Ñ🧪/#?&<42>  ' };
  const url = new URL(labelQrUrl({ ...label, unlock }, appUrl + '?unused=value#home'));
  assert.equal(url.protocol, 'https:');
  assert.equal(url.origin + url.pathname, appUrl);
  assert.equal(url.search, '');
  assert.match(url.href, /^[\x20-\x7e]+$/);
  assert.deepEqual(parseLabelQr(url.hash), { id: label.id, unlock });
  const requestUrl = new URL(url);
  requestUrl.hash = '';
  assert.equal(requestUrl.href, appUrl);
  const withoutUnlock = new URL(labelQrUrl(label, appUrl));
  assert.deepEqual(parseLabelQr(withoutUnlock.hash), { id: label.id });
});

test('QR: datos incompletos, fragmentos dañados y controles se rechazan', () => {
  assert.throws(() => labelQrUrl({ ...label, unlock: { username: 'qa', password: '' } }, appUrl));
  assert.throws(() => labelQrUrl({ ...label, unlock: { username: 'qa', password: 'a\nb' } }, appUrl));
  assert.throws(() => labelQrUrl({ ...label, unlock: { username: 'qa', password: 'a'.repeat(201) } }, appUrl));
  for (const hash of [
    '#home', '#etiqueta/', '#etiqueta/0', '#etiqueta/18446744073709551616',
    '#etiqueta/1/', '#etiqueta/1/%%%', '#etiqueta/1/abc/extra',
    '#etiqueta/1/' + btoa('one line'), '#etiqueta/1/' + btoa('a\nb\nc'),
    '#etiqueta/1/' + btoa('\xff\xff'), '#etiqueta/1/' + 'a'.repeat(513),
  ]) assert.equal(parseLabelQr(hash), null, 'Debe rechazar ' + hash.slice(0, 40));
});

test('QR: pantalla de lectura muestra las credenciales como texto y detecta enlaces dañados', () => {
  const unlock = { username: '<script>alert(1)</script>', password: '  <img src=x onerror=alert(1)>  ' };
  const hash = new URL(labelQrUrl({ ...label, unlock }, appUrl)).hash;
  const html = renderToStaticMarkup(<LabelView hash={hash} />);
  assert(html.includes('1-' + label.id) && html.includes('Usuario de desbloqueo') && html.includes('Contraseña de desbloqueo'));
  assert(html.includes('&lt;script&gt;') && html.includes('&lt;img'));
  assert(!html.includes('<script>') && !html.includes('<img src="x"'));
  assert(!html.includes('Iniciar sesión'));
  const invalid = renderToStaticMarkup(<LabelView hash="#etiqueta/invalid" />);
  assert(invalid.includes('role="alert"') && invalid.includes('incompleto o dañado'));
});
