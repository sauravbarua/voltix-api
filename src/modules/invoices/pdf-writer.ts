/** One piece of text on a page. `x` and `y` are in points from the bottom left corner of the page. */
export interface PdfLine {
  text: string;
  x: number;
  y: number;
  size: number;
  bold?: boolean;
}

/** Courier is monospaced: every character is 0.6 of the font size wide, so columns need no font metrics. */
export const COURIER_ADVANCE = 0.6;

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;

// The few typographic characters a product name may carry, written as their plain WinAnsi cousins.
const PLAIN: Record<string, string> = {
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '…': '...',
};

/** The standard fonts use WinAnsi: Latin-1 as it is, `€` at 0x80, and `?` for what the font cannot show. */
function winAnsi(text: string): number[] {
  return [...text].map((raw) => {
    const char = PLAIN[raw] ?? raw;
    if (char === '€') return 0x80;
    const code = char.codePointAt(0) ?? 0x3f;
    return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? code : 0x3f;
  });
}

/** `(`, `)` and `\` end or escape a PDF string, so they are written with a backslash. */
function pdfString(text: string): Buffer {
  const bytes = winAnsi(text).flatMap((code) =>
    code === 0x28 || code === 0x29 || code === 0x5c ? [0x5c, code] : [code],
  );
  return Buffer.from([0x28, ...bytes, 0x29]);
}

const ascii = (text: string) => Buffer.from(text, 'latin1');

/**
 * A PDF made of plain text in the standard Courier fonts: no dependency, no embedded font, no
 * compression. Objects: 1 catalog, 2 page tree, 3 and 4 the fonts, then a page and its content per page.
 */
export function writePdf(pages: PdfLine[][]): Buffer {
  const objects: Buffer[] = [
    ascii('<< /Type /Catalog /Pages 2 0 R >>'),
    ascii(
      `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ),
    ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'),
    ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>'),
  ];
  pages.forEach((lines, index) => {
    const content = Buffer.concat(
      lines.flatMap((line) => [
        ascii(`BT /${line.bold ? 'F2' : 'F1'} ${line.size} Tf ${line.x} ${line.y} Td `),
        pdfString(line.text),
        ascii(' Tj ET\n'),
      ]),
    );
    objects.push(
      ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + 2 * index} 0 R >>`,
      ),
      Buffer.concat([
        ascii(`<< /Length ${content.length} >>\nstream\n`),
        content,
        ascii('endstream'),
      ]),
    );
  });

  const chunks: Buffer[] = [ascii('%PDF-1.4\n')];
  const offsets: number[] = [];
  let position = chunks[0].length;
  objects.forEach((body, index) => {
    offsets.push(position);
    const chunk = Buffer.concat([ascii(`${index + 1} 0 obj\n`), body, ascii('\nendobj\n')]);
    chunks.push(chunk);
    position += chunk.length;
  });

  // Each cross-reference entry is exactly 20 bytes: 10 digits, a space, 5 digits, a space, a letter, a space and a line feed.
  const entries = offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  chunks.push(
    ascii(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(chunks);
}
