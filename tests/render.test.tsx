import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { MarkdownContent } from '../client/src/modules/knowledge/MarkdownContent';
import { EquipmentEditor } from '../client/src/modules/equipment/EquipmentEditor';
import { entityId } from '../client/src/shared/types';
import type { DeviceType, Session } from '../client/src/shared/types';
import type { EquipmentOptions } from '../client/src/shared/records';
import type { EquipmentRecord } from '../client/src/shared/records';
import { EquipmentGrid, equipmentColumns } from '../client/src/modules/equipment/EquipmentGrid';
import { CustodyDialog } from '../client/src/modules/equipment/CustodyDialog';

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

const sampleId = entityId('9007199254740993');
const sampleRecord: EquipmentRecord = {
  id: sampleId,
  code: 'LAP1',
  serial: '000ABC123',
  type: 'LAPTOP',
  modelId: sampleId,
  model: 'HP EliteBook',
  brand: 'HP',
  stateId: entityId('1'),
  stateCode: 'OPERATIVO',
  stateName: 'Operativo',
  hostname: 'GRAMMER-01',
  description: null,
  notes: 'Texto <script>alert(1)</script>',
  responsibleId: sampleId,
  responsible: 'Usuario de prueba',
  areaId: sampleId,
  area: 'Ingeniería',
  locationId: sampleId,
  location: 'Nave 1',
  imeis: [{ value: '000000000000001', slot: 1 }],
  line: '+524421111111',
  parentId: null,
  parentCode: null,
  components: [],
  createdAt: '2026-11-05 00:00:00.000000',
  version: '2026-11-05 00:00:00.000000',
};
test('Inventarios: columnas separadas en el orden solicitado, datos escapados y columnas adicionales de teléfono', () => {
  const expected = [
    'Id',
    'Usuario',
    'Área',
    'Lugar',
    'Nombre del equipo',
    'No. de serie',
    'Modelo',
    'Marca',
    'Equipos',
    'Observaciones',
    'Estado',
  ];
  for (const type of ['LAPTOP', 'PC', 'TELEFONO', 'OTRO'] as DeviceType[]) {
    const columns = equipmentColumns(type);
    assert.deepEqual(
      columns.filter((c) => c.key !== 'imeis' && c.key !== 'line').map((c) => c.label),
      expected,
    );
    const html = renderToStaticMarkup(
      <EquipmentGrid
        type={type}
        records={[{ ...sampleRecord, type }]}
        loading={false}
        hint=""
        actions={() => <button>Ver ficha</button>}
        onOpen={() => {}}
        openLabel="Editar"
      />,
    );
    assert(html.includes('000ABC123') && html.includes('Usuario de prueba') && html.includes('GRAMMER-01'));
    assert(!html.includes('<script>') && html.includes('&lt;script&gt;'));
    assert.equal(html.includes('000000000000001'), type === 'TELEFONO');
    assert.equal(html.includes('+524421111111'), type === 'TELEFONO');
    assert(html.includes('scope="col"'));
    assert.equal(columns[0].value(sampleRecord), '9007199254740993');
    assert(!html.includes('LAP1'));
  }
});

interface ClickProps {
  children?: ReactNode;
  onClick?: (event: { stopPropagation: () => void }) => void;
  'aria-label'?: string;
  className?: string;
}
function elements(node: ReactNode, tag: string): ReactElement<ClickProps>[] {
  const found: ReactElement<ClickProps>[] = [];
  Children.forEach(node, (child) => {
    if (!isValidElement<ClickProps>(child)) return;
    if (child.type === tag) found.push(child);
    found.push(...elements(child.props.children, tag));
  });
  return found;
}
test('Inventarios: pulsar una fila abre el equipo una vez y los botones de acciones no abren otro panel', () => {
  const opened: string[] = [];
  const grid = EquipmentGrid({
    type: 'LAPTOP',
    records: [sampleRecord],
    loading: false,
    hint: '',
    actions: () => <button>Ver ficha</button>,
    onOpen: (record) => opened.push(record.id),
    openLabel: 'Editar',
    selectedId: sampleId,
  });
  const row = elements(grid, 'tr').find((item) => item.props.onClick);
  assert(row?.props.onClick);
  assert(row.props.className?.includes('selected-row'));
  row.props.onClick({ stopPropagation() {} });
  assert.deepEqual(opened, [sampleId]);
  opened.length = 0;
  const cells = elements(row, 'td');
  const primary = elements(cells[0], 'button')[0];
  assert.equal(primary.props['aria-label'], 'Editar equipo ' + sampleId);
  let stopped = false;
  const event = {
    stopPropagation() {
      stopped = true;
    },
  };
  primary.props.onClick?.(event);
  if (!stopped) row.props.onClick(event);
  assert.deepEqual(opened, [sampleId], 'el Id también funciona como botón con teclado sin abrir dos paneles');
  opened.length = 0;
  stopped = false;
  cells.at(-1)?.props.onClick?.(event);
  if (!stopped) row.props.onClick(event);
  assert(stopped && opened.length === 0, 'las acciones de la fila conservan su función independiente');
  const readonly = renderToStaticMarkup(
    <EquipmentGrid
      type="LAPTOP"
      records={[sampleRecord]}
      loading={false}
      hint=""
      actions={() => null}
      onOpen={() => {}}
      openLabel="Ver"
    />,
  );
  assert(readonly.includes('aria-label="Ver equipo ' + sampleId + '"'));
});

test('Equipos: el panel de edición precarga los datos, conserva el Id numérico y ofrece actualizar o eliminar', () => {
  const options: EquipmentOptions = {
    catalogs: {
      models: [
        {
          id: sampleId,
          name: 'HP EliteBook',
          brandId: sampleId,
          brand: 'HP',
          type: 'LAPTOP',
          active: true,
          version: 'fixture',
        },
      ],
      brands: [],
      areas: [{ id: sampleId, name: 'Ingeniería', code: null, active: true, version: 'fixture' }],
      locations: [{ id: sampleId, name: 'Nave 1', code: null, active: true, version: 'fixture' }],
    },
    states: [{ id: entityId('1'), code: 'OPERATIVO', name: 'Operativo' }],
    responsibles: [{ id: sampleId, name: 'Usuario de prueba', area: 'Ingeniería' }],
    parents: [],
  };
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const render = (record: EquipmentRecord) =>
    renderToStaticMarkup(
      <EquipmentEditor
        record={record}
        type="LAPTOP"
        options={options}
        session={session}
        onClose={() => {}}
        onExpired={() => {}}
        onSaved={() => {}}
        onModelAdded={() => {}}
        onRetire={() => {}}
      />,
    );
  const html = render(sampleRecord);
  assert(html.includes('Id numérico ' + sampleId) && html.includes('id="equipment-id"'));
  assert(html.toLowerCase().includes('readonly=""'));
  assert(
    html.includes('value="000ABC123"') &&
      html.includes('value="GRAMMER-01"') &&
      html.includes('value="LAP1"'),
  );
  assert(html.includes('Actualizar equipo') && html.includes('Eliminar equipo'));
  assert(
    !render({ ...sampleRecord, stateCode: 'BAJA' }).includes('Eliminar equipo'),
    'no repite la baja de un equipo ya eliminado del inventario activo',
  );
});
test('Resguardo: solo fecha, modelo y precio, permite captura manual y señala los campos fijos', () => {
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const html = renderToStaticMarkup(
    <CustodyDialog
      record={{ ...sampleRecord, type: 'TELEFONO' }}
      models={[]}
      session={session}
      onClose={() => {}}
      onExpired={() => {}}
    />,
  );
  for (const field of ['custody-date', 'custody-model', 'custody-price', 'custody-amount'])
    assert(html.includes('id="' + field + '"'));
  assert(html.includes('Introducir precio manual') && html.includes('Guardar este precio'));
  assert(html.includes('destinatario, IMEI, línea y firmantes originales'));
  assert(!html.includes('id="custody-imei"') && !html.includes('id="custody-responsible"'));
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
