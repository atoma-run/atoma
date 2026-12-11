/**
 * The plain-text table the operator CLIs print: columns sized to their widest
 * cell, two spaces between them, one dashed rule under the header.
 */

function padCell(s: string, w: number): string {
  return s.length >= w ? s : s + ' '.repeat(w - s.length);
}

export function renderTable(headers: string[], rows: string[][]): string {
  const all = [headers, ...rows];
  const widths = headers.map((_, col) => Math.max(...all.map((r) => r[col]!.length)));
  const sep = widths.map((w) => '-'.repeat(w)).join('  ');
  const lines = [
    headers.map((h, i) => padCell(h, widths[i]!)).join('  '),
    sep,
    ...rows.map((r) => r.map((c, i) => padCell(c, widths[i]!)).join('  ')),
  ];
  return lines.join('\n');
}
