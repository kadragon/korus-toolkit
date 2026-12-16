import { describe, expect, it, vi } from 'vitest';
import { readTrainingPdf } from './training-pdf';

// The Node test runtime needs PDF.js's polyfills. The extension bundles the browser build.
vi.mock('pdfjs-dist', () => vi.importActual('pdfjs-dist/legacy/build/pdf.mjs'));
vi.mock('pdfjs-dist/build/pdf.worker.mjs', () => vi.importActual('pdfjs-dist/legacy/build/pdf.worker.mjs'));

type Line = string | [text: string, x: number, y: number];

function syntheticPdf(lines: Line[]): Blob {
  const placed = lines.map((line, index): [string, number, number] =>
    typeof line === 'string' ? [line, 40, 750 - index * 20] : line);
  const characters = [...new Set(placed.map(([text]) => text).join(''))];
  const hex = (text: string) => [...text].map(char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const encoding = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /SyntheticUnicode def /CMapType 2 def',
    '1 begincodespacerange <0000> <ffff> endcodespacerange',
    `${characters.length} beginbfchar`,
    ...characters.map(char => `<${hex(char)}> <${hex(char)}>`),
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
  const stream = (text: string) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F 4 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /Synthetic /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 6 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Synthetic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 600 >>',
    stream(encoding),
    stream(placed.map(([text, x, y]) => `BT /F 12 Tf ${x} ${y} Td <${hex(text)}> Tj ET`).join('\n')),
  ];
  let file = '%PDF-1.7\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return new Blob([
    file, `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`,
  ], { type: 'application/pdf' });
}

describe('local PDF text extraction', () => {
  it('reads Korean text from an Identity-H PDF with a ToUnicode map', async () => {
    const certificate = syntheticPdf([
      '교육과정: 모형 조립 입문',
      '교육기간: 2031.02.03. ~ 2031.03.04.',
      '교육시간: 2시간45분',
    ]);
    await expect(readTrainingPdf(certificate, new AbortController().signal)).resolves.toMatchObject({
      course: '모형 조립 입문',
      begin: '20310203', end: '20310304',
      actual: { hours: 2, minutes: 45 }, recognized: { hours: 2, minutes: 45 },
    });
  });

  it('joins a wrapped value that straddles its vertically centered label', async () => {
    const certificate = syntheticPdf([
      ['성 명 : 가상인물', 100, 530],
      ['가상 연수 과정 첫째 줄', 160, 505],
      ['과 정 :', 100, 500],
      ['둘째 줄', 160, 492],
      ['기 간 : 2031.02.03. ~ 2031.03.04.', 100, 470],
    ]);
    await expect(readTrainingPdf(certificate, new AbortController().signal)).resolves.toMatchObject({
      course: '가상 연수 과정 첫째 줄 둘째 줄',
      begin: '20310203', end: '20310304',
    });
  });

  it('reports that a PDF without embedded text is unreadable', async () => {
    const certificate = syntheticPdf([]);
    await expect(readTrainingPdf(certificate, new AbortController().signal)).rejects.toThrow('no readable text');
  });
});
