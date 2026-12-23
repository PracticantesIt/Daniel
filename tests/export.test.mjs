import test from 'node:test';
import assert from 'node:assert/strict';
import { csvContent } from '../client/src/shared/csv.ts';
test('CSV neutraliza fórmulas y conserva identificadores con ceros o más de 15 dígitos', () => {
  const content = csvContent(
    ['Dato'],
    [
      ['=HYPERLINK("https://example.invalid")'],
      [' +1+1'],
      ['000000000000001'],
      ['9007199254740993'],
      ['+524421111111'],
      ['+52 442 111 1111'],
      ['+52+1'],
      ['-524421111111'],
    ],
  );
  const expected = [
    "'=HYPERLINK", "' +1+1", "'000000000000001", "'9007199254740993",
    '"=""+524421111111"""', '"=""+52 442 111 1111"""', "'+52+1", "'-524421111111",
  ];
  for (const value of expected) assert(content.includes(value), value);
  assert(!content.includes("'+524421111111"));
});
test('CSV conserva acentos, comillas, comas y saltos de línea', () => {
  assert.equal(
    csvContent(['Modelo', 'Observación'], [['Edición azul', 'Primera, "segunda"\ntercera']]),
    '\uFEFF"Modelo","Observación"\r\n"Edición azul","Primera, ""segunda""\ntercera"',
  );
});
