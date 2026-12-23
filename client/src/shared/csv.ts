export function csvContent(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
): string {
  const cell = (value: string | number | null): string => {
    let s = String(value ?? '');
    // Un teléfono internacional (solo "+", dígitos y espacios) no puede ser una fórmula peligrosa;
    // se escribe como texto para que Excel conserve el "+" sin mostrar un apóstrofo.
    if (typeof value === 'string' && /^\+\d[\d ]{6,20}\d$/.test(s)) return '"=""' + s + '"""';
    if (
      /^\s*[=+\-@\t\r]/u.test(s) ||
      (typeof value === 'string' && (/^0\d+$/.test(s) || /^\d{16,}$/.test(s)))
    )
      s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}
export function downloadCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
  filename: string,
): void {
  const url = URL.createObjectURL(new Blob([csvContent(headers, rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
