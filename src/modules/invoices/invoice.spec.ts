import {
  buildInvoice,
  invoiceFilename,
  invoiceNumber,
  type InvoiceItem,
  type InvoiceOrder,
} from './invoice';
import { euros, renderInvoicePdf } from './invoice-pdf';
import { writePdf } from './pdf-writer';

const order: InvoiceOrder = {
  number: 'VX-2026-000123',
  paidAt: new Date('2026-12-15T12:00:00Z'),
  subtotalCents: 123_900,
  shippingCents: 490,
  totalCents: 124_390,
  vatIncludedCents: 20_732,
  shippingAddress: {
    firstName: 'Camille',
    lastName: 'Martin',
    line1: '12 rue de la Paix',
    line2: null,
    postalCode: '75002',
    city: 'Paris',
    country: 'FR',
    phone: '+33102030405',
  },
};
const item = (overrides: Partial<InvoiceItem> = {}): InvoiceItem => ({
  productName: 'iPhone 17 Pro',
  variantLabel: '256 Go',
  unitPriceCents: 119_900,
  quantity: 1,
  lineTotalCents: 119_900,
  ...overrides,
});
const text = (pdf: Buffer) => pdf.toString('latin1');

describe('invoiceNumber', () => {
  it('turns an order number into an invoice number', () => {
    expect(invoiceNumber('VX-2026-000123')).toBe('FA-2026-000123');
    expect(invoiceNumber('TEST-1')).toBe('FA-TEST-1');
    expect(invoiceFilename({ number: 'FA-2026-000123' })).toBe('facture-FA-2026-000123.pdf');
  });
});

describe('buildInvoice', () => {
  it('copies the order totals and snapshots, and labels each line with its variant', () => {
    const invoice = buildInvoice(order, [
      item(),
      item({
        productName: 'Coque',
        variantLabel: '',
        quantity: 2,
        unitPriceCents: 2000,
        lineTotalCents: 4000,
      }),
    ]);

    expect(invoice).toMatchObject({
      number: 'FA-2026-000123',
      orderNumber: 'VX-2026-000123',
      issuedAt: order.paidAt,
      customerName: 'Camille Martin',
      customerLines: ['12 rue de la Paix', '75002 Paris', 'France'],
      totalCents: 124_390,
      vatIncludedCents: 20_732,
    });
    expect(invoice.lines.map((line) => line.name)).toEqual(['iPhone 17 Pro (256 Go)', 'Coque']);
  });
});

describe('euros', () => {
  it('writes French amounts with plain spaces', () => {
    expect(euros(0)).toBe('0,00 €');
    expect(euros(490)).toBe('4,90 €');
    expect(euros(119_900)).toBe('1 199,00 €');
    expect(euros(100_000_005)).toBe('1 000 000,05 €');
  });
});

describe('writePdf', () => {
  it('writes a cross-reference table whose offsets point at their objects', () => {
    const pdf = text(writePdf([[{ text: 'Bonjour', x: 50, y: 700, size: 10 }]]));

    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.endsWith('%%EOF\n')).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)\n/.exec(pdf)?.[1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const offsets = [...pdf.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) =>
      Number(match[1]),
    );
    expect(offsets).toHaveLength(6);
    offsets.forEach((offset, index) => {
      const label = `${index + 1} 0 obj`;
      expect(pdf.slice(offset, offset + label.length)).toBe(label);
    });
  });

  it('escapes the characters that end a PDF string and encodes accents and the euro sign as WinAnsi', () => {
    const pdf = text(writePdf([[{ text: 'a (b) \\ é € 😀', x: 0, y: 0, size: 10 }]]));

    expect(pdf).toContain('(a \\(b\\) \\\\ \xe9 \x80 ?)');
  });

  it('writes one page object per page', () => {
    const pdf = text(writePdf([[], [], []]));
    expect(pdf).toContain('/Count 3');
  });
});

describe('renderInvoicePdf', () => {
  it('shows the numbers, the customer, the lines, the totals and the demo notice', () => {
    const pdf = text(renderInvoicePdf(buildInvoice(order, [item()])));

    for (const expected of [
      'FA-2026-000123',
      'VX-2026-000123',
      '15/12/2026',
      'Camille Martin',
      '12 rue de la Paix',
      'iPhone 17 Pro \\(256 Go\\)',
      '1 199,00 \x80',
      'Total TTC',
      '1 243,90 \x80',
      '207,32 \x80',
      'sans valeur comptable',
    ]) {
      expect(pdf).toContain(expected);
    }
  });

  it('starts a new page when the lines do not fit on one', () => {
    const items = Array.from({ length: 60 }, (_, index) =>
      item({ productName: `Article ${index}` }),
    );
    expect(text(renderInvoicePdf(buildInvoice(order, items)))).toContain('/Count 2');
    expect(text(renderInvoicePdf(buildInvoice(order, [item()])))).toContain('/Count 1');
  });

  it('wraps a long name over several rows instead of running into the price columns', () => {
    const name =
      'Un nom de produit particulièrement long qui ne tient jamais sur une seule ligne du tableau';
    const pdf = text(
      renderInvoicePdf(buildInvoice(order, [item({ productName: name, variantLabel: '' })])),
    );

    expect(pdf).toContain('Un nom de produit particulièrement long qui ne');
    expect(pdf).toContain('tient jamais sur une seule ligne du tableau');
  });
});
