import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Children, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { MarkdownContent } from '../client/src/modules/knowledge/MarkdownContent';
import { LinkButton } from '../client/src/shared/LinkButton';
import { EquipmentEditor } from '../client/src/modules/equipment/EquipmentEditor';
import { LabelPrintDialog } from '../client/src/modules/equipment/LabelPrintDialog';
import { equipmentLabel } from '../client/src/shared/equipmentLabel';
import { entityId, parseOptionCreated } from '../client/src/shared/types';
import { choiceLabel, resolveChoice } from '../client/src/shared/catalogChoices';
import { CatalogChoiceField, filterCatalogChoices } from '../client/src/shared/CatalogChoiceField';
import { ModelEditor } from '../client/src/modules/catalogs/ModelEditor';
import { PriceEditor, PricesPanel } from '../client/src/modules/catalogs/PricesPanel';
import { KnowledgeCatalogWorkspace, KnowledgePage } from '../client/src/modules/knowledge/KnowledgePage';
import { inactiveModelBody, KnowledgeModelTable } from '../client/src/modules/knowledge/KnowledgeModelPanel';
import { getSectionGuide } from '../client/src/shared/sectionGuides';
import { SectionGuide } from '../client/src/shared/SectionGuide';
import { FloatingAssistant } from '../client/src/shared/FloatingAssistant';
import {
  assistantDefaultSettings,
  assistantLauncherSize,
  assistantPanelMaxHeight,
  assistantPanelPosition,
  assistantPixels,
  assistantSettingsKey,
  moveAssistantWithKey,
  normalizeAssistantPosition,
  readAssistantSettings,
  saveAssistantSettings,
} from '../client/src/shared/assistantState';
import { InventoryHome } from '../client/src/modules/InventoryHome';
import { equipmentTypes, moduleForHash, modules } from '../client/src/shared/modules';
import { assetTabForHash, equipmentHistoryHref, historyEquipmentForHash } from '../client/src/modules/assets/operationalModel';
import { createPagePreloader, readTableDensity, saveTableDensity } from '../client/src/shared/experience';
import type { DeviceType, Session } from '../client/src/shared/types';
import type { EquipmentOptions } from '../client/src/shared/records';
import type { EquipmentRecord } from '../client/src/shared/records';
import { EquipmentGrid, equipmentColumns } from '../client/src/modules/equipment/EquipmentGrid';
import { CustodyDialog } from '../client/src/modules/equipment/CustodyDialog';
import { AssetTraceView } from '../client/src/modules/assets/AssetTraceView';
import { verifyReturnIdentity } from '../client/src/modules/assets/returnModel';
import type { ReturnDraft } from '../client/src/modules/assets/returnModel';
import { renderReturnAct } from '../client/src/modules/assets/returnPdf';
import { responsibleChoice, responsibleDestination, responsibleLabel, responsiblePickerChoices } from '../client/src/shared/responsibles';
import { documentAmount, renderCustodyPdf } from '../client/src/shared/pdfRender';
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import type { ComputerPdfLayout, CustodyPdfTemplate, CustodySnapshot } from '../client/src/shared/pdfTypes';
import { parseCustodySnapshot } from '../client/src/shared/pdfTypes';
import { parsePrice, peso } from '../client/src/shared/custody';

test('Acta de devolución: campos transparentes, texto multilínea editable y acta cerrada de lectura', async (t) => {
  const fonts = new Map([
    ['LiberationSans-Regular.ttf', 'fonts/LiberationSans-Regular.ttf'],
    ['LiberationSans-Bold.ttf', 'fonts/LiberationSans-Bold.ttf'],
    ['grammer-logo.png', 'grammer-logo.png'],
  ]);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const resource = fonts.get(url.split('/').at(-1) ?? '');
    assert(resource, 'Se solicitan únicamente los recursos locales del acta.');
    return new Response(readFileSync('client/public/' + resource));
  });
  const accessories = 'Cargador original\nAudífonos\nCable de alimentación';
  const draft: ReturnDraft = {
    version: '2026-12-04 12:00:00.000000', printed: false, movementId: null, receipt: null,
    checklist: {
      equipmentVersion: '2026-12-04 12:00:00.000000', equipmentId: entityId('631'),
      model: 'Computadora de prueba', responsible: 'Persona que entrega', receivedBy: 'María Jiménez',
      area: 'Calidad', location: 'Nave de prueba', identifierLabel: 'Número de serie', identifier: 'DEMO-631',
      date: '2026-12-04', accessories, condition: 'BUENO', damage: 'Sin daños.', backup: null, completeness: 'COMPLETO',
      handover: { review: 'REALIZADO', reset: 'REALIZADO', credentialChange: 'REALIZADO', documents: 'Acuse de recepción', destination: 'ALMACEN' },
    },
  };
  const pdf = await PDFDocument.load(await renderReturnAct([draft]));
  assert.equal(pdf.getPageCount(), 1);
  const form = pdf.getForm();
  assert.equal(form.getTextField('Accesorios recibidos').getText(), accessories);
  assert.equal(form.getTextField('Nombre de quien recibe').getText(), 'María Jiménez');
  assert(form.acroForm.dict.lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict).keys().length);
  for (const field of form.getFields()) {
    for (const widget of field.acroField.getWidgets()) {
      assert.equal(widget.getBorderStyle()?.getWidth(), 0);
      assert.equal(widget.getAppearanceCharacteristics()?.getBorderColor(), undefined);
      assert.equal(widget.getAppearanceCharacteristics()?.getBackgroundColor(), undefined);
      assert(widget.getAppearances()?.normal, 'Existe una apariencia para visualizar el campo.');
    }
  }
  const coverage = form.getTextField('Accesorios recibidos');
  assert(coverage.isMultiline());
  assert(coverage.acroField.getWidgets()[0].getRectangle().height > 40, 'Reserva altura para las tres líneas.');
  const closed = await PDFDocument.load(await renderReturnAct([{
    ...draft, movementId: entityId('41'),
    receipt: { deliveredBy: 'Persona que entrega', receivedBy: 'María Jiménez', evidence: 'Acta firmada' },
  }]));
  assert.equal(closed.getPageCount(), 1);
  assert.equal(closed.catalog.getAcroForm(), undefined);
});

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
  assert.match(html, /<a href="https:\/\/example\.com" class="link-button" target="_blank"/);
  assert(!html.includes('<script') && !html.includes('<img') && !html.includes('href="javascript:'));
});

test('Enlaces con apariencia de botón conservan navegación y descargas nativas', () => {
  const html = renderToStaticMarkup(<>
    <LinkButton href="#activos">Activos</LinkButton>
    <LinkButton href="/api/custody/1" download>Descargar Word</LinkButton>
  </>);
  assert.match(html, /<a href="#activos" class="link-button">/);
  assert.match(html, /<a href="\/api\/custody\/1" class="link-button" download="">/);
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
  assert(!html.includes('role="button"'));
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
  reportedAccessories: 'Adaptador de corriente',
  responsibleId: sampleId,
  responsible: 'Usuario de prueba',
  warehouseReturnerId: null,
  warehouseReturner: null,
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
test('Etiquetas: formato de inventario y datos de desbloqueo opcionales para el QR', () => {
  const render = (record: EquipmentRecord) =>
    renderToStaticMarkup(
      <LabelPrintDialog
        record={record}
        settings={{ dpi: 203, printer: { uid: 'fixture', name: 'Zebra de prueba', connection: 'network', deviceType: 'printer' } }}
        onPrinted={() => {}}
        onClose={() => {}}
      />,
    );
  const phone = render({ ...sampleRecord, type: 'TELEFONO', serial: null });
  assert.match(phone, /<option value="inventory" selected="">Inventario<\/option>/);
  assert(phone.includes('Línea y equipo'));
  const computer = render(sampleRecord);
  assert.match(computer, /<option value="inventory" selected="">Inventario<\/option>/);
  for (const label of [phone, computer]) {
    const username = label.match(/<input[^>]*id="print-label-account"[^>]*>/)?.[0];
    const password = label.match(/<input[^>]*id="print-label-password"[^>]*>/)?.[0];
    assert(username && !/ (name|value|required)=/.test(username));
    assert(password?.includes('type="password"') && !/ (name|value|required)=/.test(password));
    assert(label.includes('Desbloqueo en el QR (opcional)'));
  }
  assert.equal(equipmentLabel({ ...sampleRecord, type: 'TELEFONO', serial: null }).identifier, '4421111111');
  assert.equal(equipmentLabel({ ...sampleRecord, type: 'TELEFONO', serial: null, line: '+14155550123' }).identifier, '+14155550123');
  assert.equal(equipmentLabel({ ...sampleRecord, type: 'TELEFONO', serial: null, line: null }).identifier, '000000000000001');
  assert.equal(equipmentLabel(sampleRecord).identifier, sampleRecord.serial);
});

test('Etiquetas: muestra la última entrega en almacén y el responsable actual en equipos asignados', () => {
  for (const type of ['LAPTOP', 'PC', 'TELEFONO', 'OTRO'] as DeviceType[]) {
    const stored: EquipmentRecord = {
      ...sampleRecord, type, stateCode: 'ALMACEN', responsibleId: null, responsible: null,
      warehouseReturnerId: sampleId, warehouseReturner: 'Persona que entregó',
    };
    assert.equal(equipmentLabel(stored).responsible, 'Persona que entregó');
    assert.equal(equipmentLabel({ ...stored, warehouseReturner: null }).responsible, 'Sin asignar');
    assert.equal(
      equipmentLabel({ ...stored, stateCode: 'OPERATIVO', responsible: 'Responsable actual' }).responsible,
      'Responsable actual',
    );
    assert.equal(equipmentLabel({ ...stored, stateCode: 'OPERATIVO' }).responsible, 'Sin asignar');
  }
  assert.equal(equipmentLabel({ ...sampleRecord, stateCode: 'LEGADO_0', responsible: null,
    warehouseReturner: 'Entrega anterior' }).responsible, 'Entrega anterior');
  assert.equal(equipmentLabel({ ...sampleRecord, type: 'OTRO', stateCode: 'LEGADO_0', responsible: null,
    warehouseReturner: 'Entrega anterior' }).responsible, 'Sin asignar');
});

test('Inventarios: columnas propias por categoría, datos escapados e identidades solo donde corresponden', () => {
  const computerColumns = [
    'ID',
    'Usuario',
    'Área',
    'Lugar',
    'No. de serie',
    'Modelo',
    'Marca',
    'Equipos',
    'Observaciones',
  ];
  const expected: Record<DeviceType, string[]> = {
    LAPTOP: computerColumns,
    PC: computerColumns,
    TELEFONO: ['ID', 'Usuario', 'Área', 'Número', 'Modelo', 'IMEI', 'Observaciones'],
    OTRO: ['ID', 'Usuario', 'Área', 'Modelo', 'Descripción', 'Cantidad'],
  };
  for (const type of ['LAPTOP', 'PC', 'TELEFONO', 'OTRO'] as DeviceType[]) {
    const columns = equipmentColumns(type);
    const computer = type === 'LAPTOP' || type === 'PC';
    assert.deepEqual(columns.map((c) => c.label), expected[type]);
    const html = renderToStaticMarkup(
      <EquipmentGrid
        type={type}
        records={[{ ...sampleRecord, type, description: 'Descripción <script>alert(1)</script>' }]}
        loading={false}
        hint=""
        actions={() => <button>Ver equipo</button>}
        onOpen={() => {}}
        openLabel="Editar"
      />,
    );
    assert(html.includes('Usuario de prueba'));
    assert.equal(html.includes('000ABC123'), computer);
    assert(!html.includes('GRAMMER-01') && !html.includes('Nombre del equipo'));
    assert(!html.includes('<script>') && html.includes('&lt;script&gt;'));
    assert.equal(html.includes('000000000000001'), type === 'TELEFONO');
    assert.equal(html.includes('>4421111111<'), type === 'TELEFONO');
    assert(!html.includes('+524421111111'));
    assert(html.includes('scope="col"'));
    assert.equal(columns.find((column) => column.key === 'id')?.value(sampleRecord), '1-' + sampleId);
    assert(!html.includes('LAP1'));
    if (type === 'OTRO') {
      assert(html.includes('Cada fila representa una unidad de inventario.'));
      assert.equal(columns.find((column) => column.key === 'quantity')?.value(sampleRecord), '1');
      assert.equal(columns.find((column) => column.key === 'model')?.value(sampleRecord), sampleRecord.model);
    }
  }
});

test('Inventarios: almacén muestra quién entregó sin convertirlo en responsable', () => {
  const stored: EquipmentRecord = {
    ...sampleRecord, stateCode: 'ALMACEN', responsibleId: null, responsible: null,
    warehouseReturnerId: sampleId, warehouseReturner: 'Persona que entregó',
  };
  const column = equipmentColumns('LAPTOP').find((item) => item.key === 'responsible');
  assert.equal(column?.value(stored), 'Persona que entregó');
  assert.equal(column?.value({ ...stored, stateCode: 'OPERATIVO', responsible: 'Custodio actual' }), 'Custodio actual');
  const html = renderToStaticMarkup(
    <EquipmentGrid type="LAPTOP" records={[stored]} loading={false} hint="" actions={() => null}
      onOpen={() => {}} openLabel="Editar" />,
  );
  assert(html.includes('Última persona que entregó a almacén: Persona que entregó'));
});

test('Trazabilidad: ofrece filtros combinables de persona, identificador y área', () => {
  const html = renderToStaticMarkup(<AssetTraceView onExpired={() => {}} onOpen={() => {}} />);
  for (const label of ['Usuario o responsable', 'Serial o IMEI', 'Área', 'Tipo de cambio', 'Orden por fecha', 'Desde', 'Hasta', 'Evidencia'])
    assert(html.includes(label));
  assert(html.includes('Aplicar filtros') && html.includes('Limpiar filtros'));
  assert(html.includes('todas las páginas'));
  assert(html.includes('trace-filter-heading') && html.includes('Modelo, nombre, nómina o referencia'));
  assert(!html.includes('Id o modelo'));
});

test('Histórico: los enlaces actuales y anteriores llegan al mismo módulo y conservan el equipo', () => {
  const id = entityId('9007199254740998');
  const current = equipmentHistoryHref(id);
  const legacy = '#historico?equipo=' + id;
  for (const hash of [current, legacy, '#activos?tab=trace', '#activos?tab=movements', '#reasignaciones']) {
    assert.equal(moduleForHash(hash), 'activos');
    assert.equal(assetTabForHash(hash, false), 'history');
  }
  assert.equal(historyEquipmentForHash(current), id);
  assert.equal(historyEquipmentForHash(legacy), id);
  assert.equal(historyEquipmentForHash('#historico?equipo=invalido'), null);
  assert.equal(modules.filter((module) => module.label.includes('histórico')).length, 1);
});

test('Devolución: verifica el nombre y el modelo sin solicitar identificadores internos', () => {
  const context = { responsible: 'José Pérez', responsibleId: entityId('12'), model: 'HP ZBOOK G5',
    equipmentId: entityId('696'), identifierLabel: 'Id del equipo' };
  assert.deepEqual(verifyReturnIdentity(context, '  JOSÉ   PÉREZ ', 'hp zbook g5'),
    { responsibleId: entityId('12'), identifier: entityId('696') });
  assert.throws(() => verifyReturnIdentity(context, 'Otra persona', 'HP ZBOOK G5'), /nombre/);
  assert.throws(() => verifyReturnIdentity(context, 'José Pérez', 'Otro modelo'), /modelo/);
  assert.deepEqual(verifyReturnIdentity({ ...context, identifierLabel: 'Número de serie' }, 'José Pérez', ' SERIE-1 '),
    { responsibleId: entityId('12'), identifier: 'SERIE-1' });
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
    actions: () => <button>Ver equipo</button>,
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
  const primary = cells.flatMap((cell) => elements(cell, 'button')).find((button) => button.props['aria-label']?.startsWith('Editar equipo'))!;
  assert.equal(primary.props['aria-label'], 'Editar equipo ' + sampleRecord.model + ', serie ' + sampleRecord.serial);
  let stopped = false;
  const event = {
    stopPropagation() {
      stopped = true;
    },
  };
  primary.props.onClick?.(event);
  if (!stopped) row.props.onClick(event);
  assert.deepEqual(opened, [sampleId], 'el modelo también funciona como botón con teclado sin abrir dos paneles');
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
  assert(readonly.includes('aria-label="Ver equipo ' + sampleRecord.model + ', serie ' + sampleRecord.serial + '"'));
});

test('Equipos: el panel de edición muestra modelo y serie sin mostrar el identificador interno', () => {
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
      areas: [
        {
          id: sampleId,
          name: 'Ingeniería',
          code: null,
          active: true,
          version: 'fixture',
        },
      ],
      locations: [
        {
          id: sampleId,
          name: 'Nave 1',
          code: null,
          active: true,
          version: 'fixture',
        },
      ],
    },
    states: [
      { id: entityId('1'), code: 'OPERATIVO', name: 'Operativo' },
      { id: entityId('2'), code: 'MANTENIMIENTO', name: 'En mantenimiento' },
      { id: entityId('3'), code: 'ALMACEN', name: 'Almacén' },
    ],
    responsibles: [{ id: sampleId, name: 'Usuario de prueba', area: 'Ingeniería' }],
    parents: [],
  };
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const render = (record: EquipmentRecord, reassign = false) =>
    renderToStaticMarkup(
      <EquipmentEditor
        record={record}
        reassign={reassign}
        type={record.type}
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
  assert(!html.includes('Id numérico') && !html.includes('id="equipment-id"'));
  assert(html.includes(sampleRecord.model));
  assert(html.includes('value="000ABC123"'));
  assert(!html.includes('equipment-code') && !html.includes('value="LAP1"'));
  assert(!html.includes('id="equipment-hostname"') && !html.includes('value="GRAMMER-01"'));
  assert(html.includes('Actualizar equipo') && html.includes('Eliminar equipo'));
  assert(html.includes('Actualizar y PDF'));
  const phoneInput = render({ ...sampleRecord, type: 'TELEFONO' }).match(/<input[^>]*id="equipment-line"[^>]*>/)?.[0];
  assert(phoneInput?.includes('type="tel"') && phoneInput.includes('value="4421111111"') && !phoneInput.includes('+52'));
  for (const field of ['equipment-model', 'equipment-area', 'equipment-location', 'equipment-responsible']) {
    assert(html.includes('aria-controls="' + field + '-choices"'));
  }
  assert(
    html.includes('Agregar área') && html.includes('Agregar ubicación') && html.includes('Nuevo modelo'),
  );
  assert.match(html, /<input[^>]*id="equipment-responsible"[^>]*role="combobox"/);
  assert(html.includes('value="Usuario de prueba"'));
  assert.match(
    html,
    /<select[^>]*id="equipment-status"[^>]*><option value="1" selected="">Asignar<\/option><option value="3">Almacén<\/option><option value="2">Mantenimiento<\/option><\/select>/,
  );
  const warehouse = render({ ...sampleRecord, stateId: entityId('3'), stateCode: 'ALMACEN', stateName: 'Almacén',
    responsibleId: null, responsible: null, warehouseReturnerId: sampleId, warehouseReturner: 'Usuario de prueba' });
  assert.match(warehouse, /<option value="3" selected="">Almacén<\/option>/);
  const warehouseResponsible = warehouse.match(/<input[^>]*id="equipment-responsible"[^>]*>/)?.[0];
  assert(warehouseResponsible && !warehouseResponsible.includes('disabled=""') && warehouseResponsible.includes('value="Usuario de prueba"'));
  assert(warehouse.includes('Última persona que entregó') && warehouse.includes('sin asignarlo como custodio actual'));
  const sharedRecord: EquipmentRecord = { ...sampleRecord, responsibles: [
    { assignmentId: entityId('10'), id: sampleId, name: 'Usuario de prueba' },
    { assignmentId: entityId('11'), id: entityId('2'), name: 'Segunda persona' },
  ] };
  const shared = render(sharedRecord);
  assert(shared.includes('Agregar responsable') && shared.includes('value="Segunda persona"'));
  const requiredPayroll = render(sharedRecord, true).match(/<input[^>]*inputMode="numeric"[^>]*required=""[^>]*>/gi) ?? [];
  assert.equal(requiredPayroll.length, 2);
  assert(shared.includes('Todas las personas registradas comparten la misma responsabilidad'));
  assert.equal(equipmentColumns('LAPTOP').find((column) => column.key === 'responsible')?.value(sharedRecord),
    'Usuario de prueba, Segunda persona');
  const custody = renderToStaticMarkup(<CustodyDialog record={sharedRecord} models={[]} session={session}
    onClose={() => {}} onExpired={() => {}} />);
  assert(custody.includes('un solo resguardo') && custody.includes('Segunda persona'));
  const label = renderToStaticMarkup(<LabelPrintDialog record={sharedRecord}
    settings={{ dpi: 203, printer: { uid: 'fixture', name: 'Zebra de prueba', connection: 'network', deviceType: 'printer' } }}
    onPrinted={() => {}} onClose={() => {}} />);
  assert(label.includes('Persona para la etiqueta') && label.includes('Segunda persona'));
  for (const [type, code, id, label] of [
    ['LAPTOP', 'LEGADO_0', '3', 'Almacén'],
    ['TELEFONO', 'LEGADO_0', '3', 'Almacén'],
    ['OTRO', 'LEGADO_0', '8', 'Baja'],
    ['PC', 'LEGADO_1', '1', 'Asignar'],
    ['LAPTOP', 'LEGADO_2', '2', 'Mantenimiento'],
    ['LAPTOP', 'LEGADO_3', '8', 'Baja'],
  ] as const) {
    const legacy = render({ ...sampleRecord, type, stateId: entityId('8'), stateCode: code, stateName: 'Estado anterior' });
    assert(!legacy.includes('Estado anterior'));
    assert.match(legacy, new RegExp('<option value="' + id + '"(?: disabled="")? selected="">' + label + '</option>'));
  }
  assert(!html.includes('Registrar responsable nuevo') && !html.includes('equipment-new-responsible'));
  assert(
    !render({ ...sampleRecord, stateId: entityId('5'), stateCode: 'BAJA', stateName: 'Baja' }).includes('Eliminar equipo'),
    'no repite la baja de un equipo ya eliminado del inventario activo',
  );
});

test('Responsables: escritura libre, reutilización de personas y selección explícita de homónimos', () => {
  const first = { id: entityId('1'), name: 'José Pérez', area: 'IT' };
  const other = { id: entityId('2'), name: 'José Pérez', area: 'Calidad' };
  assert.deepEqual(responsibleDestination('  Nombre  Nuevo  ', []), {
    responsibleId: null,
    responsibleName: 'Nombre Nuevo',
  });
  assert.deepEqual(responsibleDestination(' josé pérez ', [first]), { responsibleId: first.id, responsibleName: null });
  assert.deepEqual(responsibleDestination('', [first]), {
    responsibleId: null,
    responsibleName: null,
  });
  assert.throws(() => responsibleDestination('José Pérez', [first, other]), /varias opciones/);
  assert.deepEqual(responsibleDestination(responsibleLabel(other), [first, other]), {
    responsibleId: other.id,
    responsibleName: null,
  });
  assert.deepEqual(responsibleDestination(choiceLabel(responsibleChoice(other)), [first, other]), {
    responsibleId: other.id,
    responsibleName: null,
  });
  assert.deepEqual(
    responsibleDestination('José Pérez', [first, other], {
      id: first.id,
      name: 'José Pérez',
    }),
    { responsibleId: first.id, responsibleName: null },
  );
  const sameAreaA = { ...first, equipment: 'HP ZBOOK · SERIE-A' };
  const sameAreaB = { ...first, id: other.id, equipment: 'HP ZBOOK · SERIE-B' };
  const labeled = [sameAreaA, sameAreaB].map(responsibleChoice);
  assert.deepEqual(responsibleDestination(choiceLabel(labeled[1], labeled), [sameAreaA, sameAreaB]),
    { responsibleId: other.id, responsibleName: null });
  assert(!choiceLabel(labeled[1], labeled).includes('Id '));
  const identical = [sameAreaA, { ...sameAreaA, id: other.id }];
  const identicalChoices = identical.map(responsibleChoice);
  assert.deepEqual(responsibleDestination(choiceLabel(identicalChoices[1], identicalChoices), identical),
    { responsibleId: other.id, responsibleName: null });
  assert.throws(() => responsibleDestination('a'.repeat(181), []), /180/);
  const cleanChoices = responsiblePickerChoices([
    { ...first, name: '  Ana  Torres  ', equipment: 'Equipo de prueba' },
    { ...first, id: entityId('4') },
    other,
  ]);
  assert.deepEqual(cleanChoices[0], { id: first.id, name: 'Ana Torres' });
  assert.equal(cleanChoices[1].detail, 'IT');
  assert.equal(cleanChoices[2].detail, 'Calidad');
  const withPayroll = { ...first, name: 'Ana Torres', payroll: '00030299' };
  const payrollChoices = responsiblePickerChoices([withPayroll, other]);
  assert.equal(payrollChoices[0]?.detail, undefined);
  assert.deepEqual(filterCatalogChoices(payrollChoices, '00030299').map((choice) => choice.id), [first.id]);
  assert.deepEqual(responsibleDestination('00030299', [withPayroll, other]), { responsibleId: first.id, responsibleName: null });
});
test('Captura libre: las sugerencias distinguen homónimos sin mostrar identificadores internos', () => {
  const first = { id: sampleId, name: 'Ingeniería', active: true, version: 'original', code: null };
  const second = { ...first, id: entityId('9007199254740994') };
  assert.equal(resolveChoice('  ingenieri\u0301a  ', [first])?.id, sampleId);
  assert.equal(resolveChoice('INGENIERIA', [first])?.version, 'original');
  assert.equal(resolveChoice('', [first]), null);
  assert.equal(resolveChoice('Área nueva', [first]), null);
  assert.equal(resolveChoice('Área inventada · Id ' + sampleId, [first]), null);
  assert.equal(resolveChoice('Ingeniería', [first, second], second.id)?.id, second.id);
  assert.equal(resolveChoice(choiceLabel(second, [first, second]), [first, second], first.id)?.id, second.id);
  assert(!choiceLabel(second, [first, second]).includes(second.id));
  assert.throws(() => resolveChoice('Ingeniería', [first, second]), /sugerencia/);
  assert.equal(resolveChoice('IT/Producción', [{ ...first, name: 'IT-Producción' }]), null);
  const models = [
    { ...first, name: 'Modelo común', detail: 'Marca A' },
    { ...second, name: 'Modelo común', detail: 'Marca B' },
  ];
  assert.throws(() => resolveChoice('Modelo común', models), /varias/);
  assert.equal(resolveChoice(choiceLabel(models[1]), models)?.id, second.id);
});
test('Captura libre: el selector conserva entrada libre y altas separadas del envío del formulario', () => {
  const choice = { id: sampleId, name: 'M'.repeat(150), detail: 'B'.repeat(100) };
  const html = renderToStaticMarkup(
    <CatalogChoiceField
      id="test-choice"
      label="Modelo"
      value="Modelo nuevo"
      choices={[choice]}
      onChange={() => {}}
      nameLimit={150}
      onCreate={() => {}}
      createLabel="Nuevo modelo"
      hint="Escribe o agrega."
    />,
  );
  assert(
    html.includes('type="button"') &&
      html.includes('role="combobox"') &&
      html.includes('aria-controls="test-choice-choices"') &&
      html.includes('aria-expanded="false"') &&
      html.includes('value="Modelo nuevo"') &&
      html.includes('for="test-choice"'),
  );
  assert(
    html.includes('aria-describedby="test-choice-hint"') &&
      html.includes('maxLength="' + choiceLabel(choice).length + '"'),
  );
  const option = { id: '1', name: 'Área nueva', code: 'AREA-X', active: true, version: 'fixture' };
  assert.equal(parseOptionCreated({ option, created: true }).option.name, 'Área nueva');
  assert.equal(
    parseOptionCreated({ option: { ...option, active: false }, created: false }).option.active,
    false,
  );
  assert.throws(() => parseOptionCreated({ option: { ...option, id: 1 }, created: true }));
});

test('Catálogos: la búsqueda de opciones admite acentos y detalles sin mostrar identificadores', () => {
  const choices = [
    { id: sampleId, name: 'Ingeniería', detail: 'Planta norte' },
    { id: entityId('9007199254740994'), name: 'Logística' },
    { id: entityId('9007199254740995'), name: 'Ingeniería', detail: 'Planta sur' },
  ];
  const original = JSON.stringify(choices);
  assert.deepEqual(filterCatalogChoices(choices, ''), choices);
  assert.deepEqual(filterCatalogChoices(choices, '   '), choices);
  assert.deepEqual(filterCatalogChoices(choices, 'ingenieria'), [choices[0], choices[2]]);
  assert.deepEqual(filterCatalogChoices(choices, 'LOGI\u0301STICA'), [choices[1]]);
  assert.deepEqual(filterCatalogChoices(choices, 'norte'), [choices[0]]);
  assert.deepEqual(filterCatalogChoices(choices, sampleId), []);
  assert.deepEqual(filterCatalogChoices(choices, choiceLabel(choices[2])), [choices[2]]);
  assert.deepEqual(filterCatalogChoices(choices, 'Área nueva'), []);
  assert.equal(JSON.stringify(choices), original);
});
test('Captura libre: modelos nuevos precargan el texto y la captura de precios funciona sin catálogo previo', () => {
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const html = renderToStaticMarkup(
    <ModelEditor
      brands={[]}
      session={session}
      initialType="PC"
      initialName="Modelo nuevo / versión 2"
      onClose={() => {}}
      onSaved={() => {}}
      onExpired={() => {}}
    />,
  );
  assert(html.includes('value="Modelo nuevo / versión 2"') && html.includes('escribe una nueva marca'));
  const emptyPrice = renderToStaticMarkup(
    <PriceEditor
      price={null}
      models={[]}
      session={session}
      onExpired={() => {}}
      onClose={() => {}}
      onSaved={() => {}}
    />,
  );
  assert(emptyPrice.includes('aria-controls="price-model-choices"') && emptyPrice.includes('Nuevo modelo'));
  const panel = renderToStaticMarkup(<PricesPanel models={[]} session={session} onExpired={() => {}} />);
  assert(!panel.includes('class="primary-button compact-button" disabled=""'));
});
test('Conocimiento: áreas, modelos, tipos y lugares con las tres acciones de la referencia', () => {
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const model = {
    id: sampleId,
    name: 'HP ZBOOK G5',
    brand: 'HP',
    brandId: sampleId,
    type: 'LAPTOP' as const,
    active: true,
    version: 'fixture',
  };
  const catalogs = {
    areas: [{ id: sampleId, name: 'GPS', code: null, active: true, version: 'fixture' }],
    locations: [{ id: sampleId, name: 'Nave 1 Planta Alta', code: null, active: true, version: 'fixture' }],
    brands: [],
    models: [model, { ...model, id: entityId('2'), name: 'Modelo inactivo', active: false }],
  };
  const html = renderToStaticMarkup(
    <KnowledgeCatalogWorkspace
      catalogs={catalogs}
      session={session}
      onExpired={() => {}}
      onModelSaved={() => {}}
      onOptionSaved={() => {}}
    />,
  );
  for (const marker of [
    'Áreas',
    'Modelos',
    'Lugares',
    'GPS',
    'Nave 1 Planta Alta',
    'HP ZBOOK G5',
    'Computadora',
    'Nombre modelo',
    'Tipo modelo',
  ])
    assert(html.includes(marker), marker);
  for (const kind of ['área', 'modelo', 'lugar'])
    for (const action of ['Agregar', 'Actualizar', 'Eliminar'])
      assert(html.includes('aria-label="' + action + ' ' + kind + '"'));
  assert(!html.includes('Modelo inactivo'));
  assert(
    html.indexOf('knowledge-areas-title') < html.indexOf('knowledge-model-title') &&
      html.indexOf('knowledge-model-title') < html.indexOf('knowledge-locations-title'),
  );
  assert(html.includes('value="LAPTOP"') && !html.includes('value="COMPUTADORA"'));
  const reader = renderToStaticMarkup(
    <KnowledgeCatalogWorkspace
      catalogs={catalogs}
      session={{ ...session, user: { ...session.user, roles: ['LECTOR'] } }}
      onExpired={() => {}}
      onModelSaved={() => {}}
      onOptionSaved={() => {}}
    />,
  );
  assert.equal((reader.match(/disabled="" aria-label="(?:Agregar|Actualizar|Eliminar)/g) ?? []).length, 9);
  const unavailable = renderToStaticMarkup(
    <KnowledgeCatalogWorkspace
      catalogs={null}
      loading={false}
      session={session}
      onExpired={() => {}}
      onModelSaved={() => {}}
      onOptionSaved={() => {}}
    />,
  );
  assert.equal(
    (unavailable.match(/disabled="" aria-label="(?:Agregar|Actualizar|Eliminar)/g) ?? []).length,
    9,
    'una carga fallida no permite altas invisibles',
  );
  const page = renderToStaticMarkup(<KnowledgePage session={session} onExpired={() => {}} />);
  assert(
    page.includes('Áreas, modelos y lugares') &&
      page.includes('Artículos y guías') &&
      !page.includes('Nuevo artículo'),
  );
});
test('Conocimiento: la fila y el botón del modelo seleccionan una vez y Eliminar conserva el snapshot original', () => {
  const model = {
    id: sampleId,
    name: 'Modelo original',
    brand: 'Marca original',
    brandId: sampleId,
    type: 'PC' as const,
    active: true,
    version: 'version-original',
  };
  const selected: string[] = [];
  const table = KnowledgeModelTable({
    models: [model],
    selectedId: sampleId,
    loading: false,
    onSelect: (item) => selected.push(item.id),
  });
  const row = elements(table, 'tr').find((item) => item.props.onClick)!;
  row.props.onClick?.({ stopPropagation() {} });
  assert.deepEqual(selected, [sampleId]);
  selected.length = 0;
  let stopped = false;
  elements(row, 'button')[0].props.onClick?.({
    stopPropagation() {
      stopped = true;
    },
  });
  if (!stopped) row.props.onClick?.({ stopPropagation() {} });
  assert.deepEqual(selected, [sampleId]);
  const draft = { ...model, name: 'Cambios sin guardar', brand: 'Otra marca' };
  assert.notDeepEqual(inactiveModelBody(model), inactiveModelBody(draft));
  assert.deepEqual(inactiveModelBody(model), {
    name: 'Modelo original',
    brand: 'Marca original',
    type: 'PC',
    active: false,
    version: 'version-original',
  });
});
test('Interfaz: todas las secciones disponen de ayuda accesible y conservan la moneda del resguardo', () => {
  for (const module of modules) {
    const guide = getSectionGuide(module.key);
    if (equipmentTypes[module.key]) {
      assert.deepEqual(guide.steps.map(step => step.title), [
        'Registrar compra', 'Asignar un equipo disponible', 'Hoja de resguardo', 'Enviar para firma',
      ]);
    } else {
      assert.equal(guide.steps.length, 3);
    }
    assert(guide.steps.every((step) => step.title.length > 0 && step.description.length > 0));
    const html = renderToStaticMarkup(<SectionGuide moduleKey={module.key} />);
    assert(html.includes('Cómo usar esta sección') && html.includes('aria-expanded="false"'));
  }
  assert(getSectionGuide('telefonos').steps[2].description.includes('MXN'));
  assert(getSectionGuide('laptops').steps[2].description.includes('USD'));
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const home = renderToStaticMarkup(<InventoryHome session={session} onExpired={() => {}} />);
  assert(
    home.includes('Resumen de dispositivos') &&
      home.includes('href="#telefonos"') &&
      home.includes('href="#activos"') &&
      home.includes('href="#admins"'),
  );
  assert(!home.includes('696'));
  assert(!home.includes('href="#reasignaciones"'));
  assert.match(home, /href="\?base=vieja#home\?tab=disponibles" target="_blank" rel="noopener"/);
  assert.match(home, /href="\?base=vieja#home\?tab=mantenimiento" target="_blank" rel="noopener"/);
  assert(!modules.some((module) => module.label === 'Reasignaciones'));
  const reader = renderToStaticMarkup(
    <InventoryHome
      session={{ ...session, user: { ...session.user, roles: ['LECTOR'] } }}
      onExpired={() => {}}
    />,
  );
  assert(reader.includes('href="#telefonos"') && reader.includes('href="#activos"') && !reader.includes('href="#admins"'));
});
test('Interfaz: densidad personal recuperable y almacenamiento bloqueado no impiden utilizar el sistema', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  assert.equal(readTableDensity(storage), 'comfortable');
  saveTableDensity('compact', storage);
  assert.equal(readTableDensity(storage), 'compact');
  saveTableDensity('comfortable', storage);
  assert.equal(readTableDensity(storage), 'comfortable');
  assert.equal(readTableDensity({ getItem: () => 'unrecognized' }), 'comfortable');
  assert.equal(
    readTableDensity({
      getItem: () => {
        throw new Error('blocked');
      },
    }),
    'comfortable',
  );
  assert.doesNotThrow(() =>
    saveTableDensity('compact', {
      setItem: () => {
        throw new Error('blocked');
      },
    }),
  );
});
test('Ayudante GRAMMER: recuerda solo sus preferencias y tolera datos corruptos o almacenamiento bloqueado', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  assert.deepEqual(readAssistantSettings(storage), assistantDefaultSettings);
  const settings = { position: { x: 0.25, y: 0.75 }, paused: true };
  const settingsWithExtraFields = { ...settings, ignored: 'No guardar' };
  saveAssistantSettings(settingsWithExtraFields, storage);
  assert.deepEqual(readAssistantSettings(storage), settings);
  assert.deepEqual(JSON.parse(values.get(assistantSettingsKey)!), settings);
  for (const corrupt of [
    '{',
    'null',
    '[]',
    '{}',
    '{"position":{"x":"0.5","y":0.5}}',
    '{"position":{"x":-1,"y":2}}',
    '{"position":{"x":1e999,"y":0}}',
  ]) {
    assert.deepEqual(
      readAssistantSettings({ getItem: () => corrupt }).position,
      assistantDefaultSettings.position,
    );
  }
  assert.equal(readAssistantSettings({ getItem: () => '{"paused":"true"}' }).paused, false);
  assert.deepEqual(
    readAssistantSettings({
      getItem: () => {
        throw new Error('blocked');
      },
    }),
    assistantDefaultSettings,
  );
  assert.doesNotThrow(() =>
    saveAssistantSettings(settings, {
      setItem: () => {
        throw new Error('blocked');
      },
    }),
  );
});

test('Ayudante GRAMMER: al redimensionar conserva la posición y mantiene mascota y panel dentro de la pantalla', () => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 320, height: 568 },
    { width: 320, height: 180 },
  ]) {
    for (const position of [
      { x: 0, y: 0 },
      { x: 0.4, y: 0.6 },
      { x: 1, y: 1 },
    ]) {
      const point = assistantPixels(position, viewport);
      assert(point.x >= 12 && point.y >= 12);
      assert(point.x + assistantLauncherSize.width <= viewport.width - 12);
      assert(point.y + assistantLauncherSize.height <= viewport.height - 12);
      const recovered = normalizeAssistantPosition(point, viewport);
      assert(Math.abs(recovered.x - position.x) < 1e-10 && Math.abs(recovered.y - position.y) < 1e-10);
      const panel = {
        width: Math.min(340, viewport.width - 24),
        height: Math.min(360, assistantPanelMaxHeight(point, viewport)),
      };
      const popup = assistantPanelPosition(point, viewport, panel);
      assert(popup.x >= 12 && popup.y >= 12);
      assert(popup.x + panel.width <= viewport.width - 12);
      assert(popup.y + panel.height <= viewport.height - 12);
      if (viewport.height >= 568)
        assert(
          popup.y + panel.height <= point.y - 12 + 1e-10 ||
            popup.y >= point.y + assistantLauncherSize.height + 12 - 1e-10,
          'con altura suficiente el panel deja accesible el botón Mover de la mascota',
        );
    }
  }
  const viewport = { width: 320, height: 568 };
  assert.deepEqual(normalizeAssistantPosition({ x: -10000, y: 10000 }, viewport), { x: 0, y: 1 });
  const tiny = { width: 80, height: 100 };
  const point = assistantPixels(
    normalizeAssistantPosition({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, tiny),
    tiny,
  );
  assert(Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.y >= 0);
  const popup = assistantPanelPosition(point, tiny, {
    width: 340,
    height: 360,
  });
  assert(Number.isFinite(popup.x) && Number.isFinite(popup.y) && popup.x >= 0 && popup.y >= 0);
});

test('Ayudante GRAMMER: se mueve con el teclado sin salir de los límites y Home lo devuelve a la esquina', () => {
  const viewport = { width: 1280, height: 800 },
    position = { x: 0.5, y: 0.5 };
  const original = assistantPixels(position, viewport);
  for (const [key, expectedX, expectedY] of [
    ['ArrowLeft', -24, 0],
    ['ArrowRight', 24, 0],
    ['ArrowUp', 0, -24],
    ['ArrowDown', 0, 24],
  ] as const) {
    const moved = moveAssistantWithKey(position, key, viewport);
    assert(moved);
    const point = assistantPixels(moved, viewport);
    assert(Math.abs(point.x - original.x - expectedX) < 1e-10);
    assert(Math.abs(point.y - original.y - expectedY) < 1e-10);
  }
  assert.deepEqual(moveAssistantWithKey(position, 'Home', viewport), assistantDefaultSettings.position);
  assert.equal(moveAssistantWithKey(position, 'Tab', viewport), null);
  assert.equal(moveAssistantWithKey(position, 'Escape', viewport), null);
  assert.deepEqual(moveAssistantWithKey({ x: 0, y: 0 }, 'ArrowLeft', viewport), { x: 0, y: 0 });
  assert.deepEqual(moveAssistantWithKey({ x: 1, y: 1 }, 'ArrowDown', viewport), { x: 1, y: 1 });
  assert.deepEqual(position, { x: 0.5, y: 0.5 }, 'el movimiento no modifica la posición entregada');
});

test('Ayudante GRAMMER: inicia minimizado, con sprite local y control de movimiento descrito para teclado', () => {
  const html = renderToStaticMarkup(<FloatingAssistant moduleKey="telefonos" />);
  assert(html.includes('src="/Daniel/inventarioIt/grammer-helper-pixel.png"'));
  assert(html.includes('aria-label="Abrir ayuda de GRAMMER"') && html.includes('aria-expanded="false"'));
  assert(html.includes('aria-label="Mover al ayudante"') && html.includes('draggable="false"'));
  assert(!html.includes('<aside') && !html.includes('GRAMMER · Tu ayudante'));
  const instructionsId = html.match(/aria-describedby="([^"]+)"/)?.[1];
  assert(instructionsId && html.includes('id="' + instructionsId + '"'));
  assert(html.includes('usa las flechas') && html.includes('Inicio me devuelve a la esquina'));
  assert(!html.includes('autofocus') && !html.includes('<dialog'));
  let opened = 0;
  const trigger = SectionGuide({
    moduleKey: 'telefonos',
    onOpenAssistant: () => {
      opened++;
    },
  });
  elements(trigger, 'button')[0].props.onClick?.({ stopPropagation() {} });
  assert.equal(opened, 1, 'el acceso a la ayuda abre un solo ayudante');
});

test('Interfaz: la precarga reutiliza una descarga concurrente y permite reintentar tras un fallo', async () => {
  let calls = 0;
  const preload = createPagePreloader(async () => {
    calls++;
    return { page: 'equipment' };
  });
  const first = preload(),
    second = preload();
  assert.equal(first, second);
  const module = await first;
  assert.equal(calls, 1);
  assert.equal(await preload(), module);
  let attempts = 0;
  const retry = createPagePreloader(async () => {
    if (++attempts === 1) throw new Error('network');
    return 'ready';
  });
  await assert.rejects(retry(), /network/);
  assert.equal(await retry(), 'ready');
  assert.equal(attempts, 2);
});
test('PDF: hoja de resguardo válida, precios exactos e integridad de la plantilla', async () => {
  const fonts = {
    regular: new Uint8Array(readFileSync('client/public/fonts/LiberationSans-Regular.ttf')),
    bold: new Uint8Array(readFileSync('client/public/fonts/LiberationSans-Bold.ttf')),
  };
  assert.equal(documentAmount('9999999999.99'), '9,999,999,999.99');
  assert.equal(documentAmount('6999.00'), '6,999');
  assert.throws(() => documentAmount('1e3'));
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  page.drawText('Fixed template', {
    font: await source.embedFont(StandardFonts.Helvetica),
    x: 72,
    y: 700,
    size: 12,
  });
  const template: CustodyPdfTemplate = {
    templateHash: 'a'.repeat(64),
    pdf: await source.save(),
    layout: {
      pageWidth: 612,
      pageHeight: 792,
      priceSplit: 312.1,
      modelSplit: 439.2,
      modelBottom: 455.97,
      footerSplit: 758,
      tableTop: 428.11,
      borders: [64.067, 179.408, 548.137],
      date: { right: 522, baseline: 143.72, size: 12.059 },
      paragraph: {
        x: 72,
        baseline: 212.55,
        width: 468,
        size: 12.059,
        lineHeight: 13.838,
        originalLines: 8,
        runs: [
          { text: 'Importe: ', bold: false, underline: false },
          { text: '', bold: true, underline: true, amount: true },
        ],
      },
      model: {
        x: 184.91,
        baseline: 437.89,
        width: 357,
        size: 9.931,
        lineHeight: 12.41,
      },
      observation: { x: 300, baseline: 525, size: 12.059 },
    },
  };
  const snapshot = {
    id: sampleId,
    date: '2026-11-05',
    model: 'Modelo de prueba',
    amount: '6999.50',
    currency: 'MXN' as const,
    equipment: null,
    templateHash: template.templateHash,
  };
  const custody = await PDFDocument.load(await renderCustodyPdf(template, snapshot, fonts));
  assert.equal(custody.getPageCount(), 1);
  await assert.rejects(
    () => renderCustodyPdf(template, { ...snapshot, templateHash: 'b'.repeat(64) }, fonts),
    /plantilla/,
  );
});
test('Precios y resguardos: moneda explícita y datos del equipo para cómputo', () => {
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const html = renderToStaticMarkup(
    <CustodyDialog
      record={sampleRecord}
      models={[]}
      session={session}
      onClose={() => {}}
      onExpired={() => {}}
    />,
  );
  assert(html.includes('Precio (USD)') && html.includes('Usuario de prueba') && html.includes('000ABC123'));
  assert(!html.includes('GRAMMER-01') && !html.includes(' · Nombre:'));
  assert(html.includes('Introducir precio manual') && html.includes('Guardar este precio'));
  assert(!html.includes('incluidos el destinatario, IMEI'));
  const price = parsePrice({
    id: '1',
    modelId: '1',
    model: 'Modelo',
    brand: 'Marca',
    type: 'PC',
    label: 'Reposición',
    amount: '1645.28',
    currency: 'USD',
    active: true,
    version: 'fixture',
  });
  assert.equal(price.currency, 'USD');
  assert(peso(price.amount, price.currency).endsWith(' USD'));
  assert.throws(() => parsePrice({ ...price, currency: 'EUR' }));
  const snapshot = {
    id: '1',
    date: '2026-11-05',
    model: 'Modelo',
    amount: '1645.28',
    currency: 'USD',
    templateHash: 'a'.repeat(64),
    equipment: {
      type: 'PC',
      recipient: 'Prueba',
      serial: 'S1',
      hostname: 'PC1',
      specifications: '',
      condition: 'Operativo',
      accessories: '',
      accessoryCount: '',
    },
  };
  assert.equal(parseCustodySnapshot(snapshot).equipment?.hostname, 'PC1');
  assert.throws(() => parseCustodySnapshot({ ...snapshot, currency: 'MXN' }));
});
test('PDF cómputo: conserva datos completos y continúa las firmas cuando crece la tabla', async () => {
  const fonts = Object.fromEntries(
    ['Sans-Regular', 'Sans-Bold', 'Serif-Regular', 'Serif-Bold'].map((name, index) => [
      ['regular', 'bold', 'serif', 'serifBold'][index],
      new Uint8Array(readFileSync('client/public/fonts/Liberation' + name + '.ttf')),
    ]),
  ) as {
    regular: Uint8Array;
    bold: Uint8Array;
    serif: Uint8Array;
    serifBold: Uint8Array;
  };
  const source = await PDFDocument.create();
  const page = source.addPage([612.18, 792]);
  page.drawText('Formato sintético de prueba', {
    x: 80,
    y: 700,
    font: await source.embedFont(StandardFonts.Helvetica),
    size: 12,
  });
  const layout: ComputerPdfLayout = {
    kind: 'computer',
    pageWidth: 612.18,
    pageHeight: 792,
    date: { right: 500.3, baseline: 138.75, size: 10.995 },
    intro: {
      x: 85.17,
      baseline: 166.42,
      width: 441.83,
      size: 12.059,
      lineHeight: 13.84,
      originalLines: 3,
      prefix: 'Entrega de equipo de',
      suffix: '. Uso exclusivo del trabajo.',
    },
    paragraph: {
      x: 85.17,
      baseline: 207.58,
      width: 441.83,
      size: 12.059,
      lineHeight: 13.838,
      originalLines: 9,
      runs: [{ text: '', amount: true, bold: true, underline: true }],
    },
    introSplit: 196.7,
    priceSplit: 321.1,
    tableHeaderBottom: 460.95,
    rowBottom: 565.27,
    accessoryBottom: 578.39,
    footerSplit: 754,
    model: {
      x: 144.45,
      baseline: 470.52,
      width: 159.6,
      size: 9.931,
      lineHeight: 11.7,
    },
    borders: [79.85, 139.12, 310.17, 368.37, 517.44],
    signature: {
      x: 427.37,
      baseline: 645.12,
      size: 12.059,
      width: 184,
      lineHeight: 13.84,
      notesTop: 674.9,
      notesBottom: 731,
    },
  };
  const template = {
    templateHash: 'a'.repeat(64),
    pdf: await source.save(),
    layout,
  };
  const snapshot: CustodySnapshot = {
    id: sampleId,
    date: '2026-11-05',
    amount: '1499.50',
    model: 'Modelo de prueba',
    currency: 'USD',
    templateHash: template.templateHash,
    equipment: {
      type: 'LAPTOP',
      recipient: 'Persona de prueba',
      serial: 'SERIE-01',
      hostname: 'PC-01',
      specifications: '',
      condition: 'Operativo',
      accessories: '',
      accessoryCount: '',
    },
  };
  assert.equal((await PDFDocument.load(await renderCustodyPdf(template, snapshot, fonts))).getPageCount(), 1);
  const expanded = {
    ...snapshot,
    model:
      'Modelo corporativo con descripción extensa del equipo seleccionado para probar el ajuste de filas',
    equipment: {
      ...snapshot.equipment!,
      specifications:
        'Especificaciones registradas del equipo para comprobar que la información completa se conserva. '.repeat(
          3,
        ),
      accessories: 'Monitor externo, teclado y ratón de prueba con adaptador original registrado',
      accessoryCount: '4',
    },
  };
  assert.equal((await PDFDocument.load(await renderCustodyPdf(template, expanded, fonts))).getPageCount(), 2);
  await assert.rejects(() => renderCustodyPdf(template, { ...snapshot, currency: 'MXN' }, fonts), /USD/);
});
test('Resguardo de teléfono: muestra al responsable guardado y admite precio manual', () => {
  const session: Session = {
    user: { id: sampleId, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
  const html = renderToStaticMarkup(
    <CustodyDialog
      record={{ ...sampleRecord, type: 'TELEFONO', responsible: 'Ana Núñez' }}
      models={[]}
      session={session}
      onClose={() => {}}
      onExpired={() => {}}
    />,
  );
  for (const field of ['custody-date', 'custody-model', 'custody-price', 'custody-amount'])
    assert(html.includes('id="' + field + '"'));
  assert(html.includes('Introducir precio manual') && html.includes('Guardar este precio'));
  assert(html.includes('Generar y descargar PDF') && html.includes('Descargar Word'));
  assert(html.includes('Responsable · Ana Núñez') && html.includes('Área en la firma · Ingeniería'));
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
  const session: Session = {
    user: { id, nombre_usuario: 'Prueba', roles: ['ADMIN'] },
    csrfToken: 'fixture',
  };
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
    assert(html.includes('for="equipment-model"'));
    assert(!html.includes('id="equipment-state"'));
    const computer = type === 'LAPTOP' || type === 'PC';
    assert.equal(html.includes('id="equipment-serial"'), computer);
    assert.equal(html.includes('id="equipment-imei1"'), type === 'TELEFONO');
    assert.equal(html.includes('id="equipment-imei2"'), type === 'TELEFONO');
    assert.equal(html.includes('id="equipment-line"'), type === 'TELEFONO');
    assert(!html.includes('id="equipment-hostname"'));
    assert.equal(html.includes('id="equipment-description"'), type !== 'TELEFONO');
    assert.equal(html.includes('Especificaciones'), computer);
    assert.equal(html.includes('id="equipment-parent"'), type === 'OTRO');
    assert(html.includes('Guardar equipo'));
  }
});
