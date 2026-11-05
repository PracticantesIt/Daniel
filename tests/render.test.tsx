import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownContent } from '../client/src/modules/knowledge/MarkdownContent';
import { EquipmentEditor } from '../client/src/modules/equipment/EquipmentEditor';
import { entityId } from '../client/src/shared/types';
import type { DeviceType, Session } from '../client/src/shared/types';
import type { EquipmentOptions } from '../client/src/shared/records';

test('Conocimiento: Markdown con tablas y enlaces seguros, sin ejecutar HTML ni cargar imágenes remotas', () => {
  const html = renderToStaticMarkup(
    <MarkdownContent
      content={
        '## Guía\n\n| Equipo | Estado |\n|---|---|\n| Laptop | Revisado |\n\n[Documento](https://example.com)\n\n[Inseguro](javascript:alert(1))\n\n![Rastreo](https://example.invalid/track.png)\n\n<script>alert(1)</script>'
      }
    />,
  );
  assert(html.includes('<h2>Guía</h2>') && html.includes('<table>'));
  assert(html.includes('rel="noopener noreferrer"'));
  assert(!html.includes('<script') && !html.includes('<img') && !html.includes('href="javascript:'));
});
test('Equipos: los cuatro tipos muestran los campos adecuados y conservan los IDs grandes', () => {
  const id = entityId('9007199254740993');
  const types: DeviceType[] = ['LAPTOP', 'PC', 'TELEFONO', 'OTRO'];
  const options: EquipmentOptions = {
    catalogs: {
      models: types.map((type, i) => ({
        id: entityId(String(i + 1)),
        name: 'Modelo ' + type,
        brandId: id,
        brand: 'Marca',
        type,
        active: true,
        version: 'fixture',
      })),
      brands: [{ id, name: 'Marca', code: null, active: true, version: 'fixture' }],
      areas: [],
      locations: [],
    },
    states: [{ id, code: 'OPERATIVO', name: 'Operativo' }],
    responsibles: [],
    parents: [],
  };
  const session: Session = { user: { id, nombre_usuario: 'Prueba', roles: ['ADMIN'] }, csrfToken: 'fixture' };
  for (const type of types) {
    const html = renderToStaticMarkup(
      <EquipmentEditor
        record={null}
        type={type}
        options={options}
        session={session}
        onClose={() => {}}
        onExpired={() => {}}
        onSaved={() => {}}
        onModelAdded={() => {}}
      />,
    );
    assert(html.includes('Modelo ' + type));
    assert(html.includes('value="9007199254740993"'));
    assert.equal(html.includes('id="equipment-imei1"'), type === 'TELEFONO' || type === 'OTRO');
    assert.equal(html.includes('id="equipment-parent"'), type === 'OTRO');
    assert(html.includes('Guardar equipo'));
  }
});
