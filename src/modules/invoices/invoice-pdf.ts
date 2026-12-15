import type { Invoice } from './invoice';
import { COURIER_ADVANCE, type PdfLine, writePdf } from './pdf-writer';

const MARGIN = 50;
const TOP = 790;
const BOTTOM = 70;
const SIZE = 10;
const LEADING = 14;
const COLUMNS = 82;
const NAME_WIDTH = 46;
const QUANTITY_END = 52;
const UNIT_END = 67;

/** `1 199,00 €`, written with plain spaces because the PDF font has no narrow no-break space. */
export function euros(cents: number): string {
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${whole},${String(cents % 100).padStart(2, '0')} €`;
}

const date = (value: Date) =>
  new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(value);

/** Breaks a name at spaces into pieces of at most `width` characters; a longer word is cut. */
function wrap(text: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(' ')) {
    const candidate = row ? `${row} ${word}` : word;
    if (candidate.length <= width) {
      row = candidate;
      continue;
    }
    if (row) rows.push(row);
    let rest = word;
    while (rest.length > width) {
      rows.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    row = rest;
  }
  if (row) rows.push(row);
  return rows;
}

/** A page of plain text laid out on a character grid. */
export function renderInvoicePdf(invoice: Invoice): Buffer {
  const pages: PdfLine[][] = [[]];
  let y = TOP;

  const advance = (lines = 1) => {
    y -= LEADING * lines;
    if (y < BOTTOM) {
      pages.push([]);
      y = TOP;
    }
  };
  const put = (column: number, text: string, options: { size?: number; bold?: boolean } = {}) => {
    const size = options.size ?? SIZE;
    pages[pages.length - 1].push({
      text,
      x: MARGIN + column * SIZE * COURIER_ADVANCE,
      y,
      size,
      bold: options.bold,
    });
  };
  const putRight = (endColumn: number, text: string, bold = false) =>
    put(endColumn - text.length, text, { bold });
  const rule = () => {
    put(0, '-'.repeat(COLUMNS));
    advance();
  };

  put(0, 'FACTURE', { size: 18, bold: true });
  advance(2);
  put(0, `Numéro de facture : ${invoice.number}`);
  advance();
  put(0, `Date : ${date(invoice.issuedAt)}`);
  advance();
  put(0, `Commande : ${invoice.orderNumber}`);
  advance(2);

  put(0, 'Vendeur', { bold: true });
  advance();
  for (const text of [invoice.sellerName, ...invoice.sellerLines]) {
    put(0, text);
    advance();
  }
  advance();

  put(0, 'Facturé à', { bold: true });
  advance();
  for (const text of [invoice.customerName, ...invoice.customerLines]) {
    put(0, text);
    advance();
  }
  advance();

  put(0, 'Désignation', { bold: true });
  putRight(QUANTITY_END, 'Qté', true);
  putRight(UNIT_END, 'Prix unitaire', true);
  putRight(COLUMNS, 'Total', true);
  advance();
  rule();
  for (const line of invoice.lines) {
    const [first, ...more] = wrap(line.name, NAME_WIDTH);
    put(0, first ?? '');
    putRight(QUANTITY_END, String(line.quantity));
    putRight(UNIT_END, euros(line.unitPriceCents));
    putRight(COLUMNS, euros(line.lineTotalCents));
    advance();
    for (const rest of more) {
      put(0, rest);
      advance();
    }
  }
  rule();

  const totals: [string, number, boolean][] = [
    ['Sous-total', invoice.subtotalCents, false],
    ['Livraison', invoice.shippingCents, false],
    ['Total TTC', invoice.totalCents, true],
    ['dont TVA', invoice.vatIncludedCents, false],
    ['soit Total HT', invoice.totalCents - invoice.vatIncludedCents, false],
  ];
  for (const [label, cents, bold] of totals) {
    put(UNIT_END - 14, label, { bold });
    putRight(COLUMNS, euros(cents), bold);
    advance();
  }

  advance();
  put(0, 'Document de démonstration, sans valeur comptable ni fiscale.');

  return writePdf(pages);
}
