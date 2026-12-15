import { UnrecoverableError } from 'bullmq';
import type { EmailJob, OrderConfirmationData } from './email-job';
import { renderEmail } from './render-email';

const WEB = 'https://voltix.example.test';
const flat = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

const order = {
  firstName: 'Camille',
  orderId: '0b0f6e2a-4a5c-4c43-8d1e-2f6d1d5a9b11',
  orderNumber: 'VX-000042',
};
const confirmation: OrderConfirmationData = {
  ...order,
  lines: [
    { name: 'iPhone 17 Pro 256 Go', quantity: 1, unitPriceCents: 119_900 },
    { name: 'Coque <MagSafe> & "verre"', quantity: 2, unitPriceCents: 2_950 },
  ],
  subtotalCents: 125_800,
  shippingCents: 490,
  totalCents: 126_290,
  vatIncludedCents: 21_048,
  shippingAddress: {
    firstName: 'Camille',
    lastName: 'Martin',
    line1: '12 rue de la Paix',
    line2: null,
    postalCode: '75002',
    city: 'Paris',
    country: 'FR',
    phone: '0102030405',
  },
};

describe('renderEmail', () => {
  it.each([
    ['EMAIL_VERIFICATION', 'Voltix : votre code de vérification'],
    ['PASSWORD_RESET', 'Voltix : votre code de réinitialisation'],
  ] as const)('renders the %s code mail in French, in HTML and plain text', (template, subject) => {
    const email = renderEmail(
      { template, to: 'camille@example.test', data: { firstName: 'Camille', code: '482913' } },
      WEB,
    );

    expect(email.to).toBe('camille@example.test');
    expect(email.subject).toBe(subject);
    expect(email.html).toContain('482913');
    expect(email.html).toContain('<html lang="fr">');
    expect(email.html).toContain('Voltix');
    expect(email.text).toContain('482913');
    expect(email.text).toContain('10 minutes');
    expect(email.text).not.toMatch(/<[a-z]/i);
  });

  it('renders the order confirmation with lines, totals, address and the order link', () => {
    const email = renderEmail(
      { template: 'ORDER_CONFIRMATION', to: 'camille@example.test', data: confirmation },
      WEB,
    );
    const text = flat(email.text);

    expect(email.subject).toBe('Voltix : confirmation de votre commande n° VX-000042');
    expect(text).toContain('iPhone 17 Pro 256 Go × 1 : 1 199,00 €');
    expect(text).toContain('× 2 : 59,00 €');
    expect(text).toContain('Livraison : 4,90 €');
    expect(text).toContain('Total TTC : 1 262,90 €');
    expect(text).toContain('Dont TVA : 210,48 €');
    expect(text).toContain('12 rue de la Paix');
    expect(text).toContain('75002 Paris');
    expect(email.html).toContain(`href="${WEB}/account/orders/${order.orderId}"`);
    expect(text).toContain(`${WEB}/account/orders/${order.orderId}`);
  });

  it('attaches the invoice to the order confirmation when the job carries one, and only then', () => {
    const plain = renderEmail(
      { template: 'ORDER_CONFIRMATION', to: 'a@example.test', data: confirmation },
      WEB,
    );
    const withInvoice = renderEmail(
      {
        template: 'ORDER_CONFIRMATION',
        to: 'a@example.test',
        data: {
          ...confirmation,
          invoice: {
            filename: 'facture-FA-1.pdf',
            pdfBase64: Buffer.from('%PDF-demo').toString('base64'),
          },
        },
      },
      WEB,
    );

    expect(plain.attachments).toBeUndefined();
    expect(withInvoice.attachments).toEqual([
      {
        filename: 'facture-FA-1.pdf',
        content: Buffer.from('%PDF-demo'),
        contentType: 'application/pdf',
      },
    ]);
    expect(withInvoice.text).toContain('Votre facture est jointe');
    expect(plain.text).not.toContain('facture');
  });

  it('escapes customer-controlled text in the HTML', () => {
    const email = renderEmail(
      { template: 'ORDER_CONFIRMATION', to: 'a@example.test', data: confirmation },
      WEB,
    );
    const hostile = renderEmail(
      {
        template: 'EMAIL_VERIFICATION',
        to: 'a@example.test',
        data: { firstName: '<script>alert(1)</script>', code: '1' },
      },
      WEB,
    );

    expect(email.html).toContain('Coque &lt;MagSafe&gt; &amp; &quot;verre&quot;');
    expect(email.html).not.toContain('<MagSafe>');
    expect(hostile.html).not.toContain('<script>');
    expect(hostile.html).toContain('&lt;script&gt;');
  });

  it('renders the shipping mail with carrier, tracking number and link', () => {
    const email = renderEmail(
      {
        template: 'ORDER_SHIPPED',
        to: 'a@example.test',
        data: { ...order, carrier: 'Colissimo', trackingNumber: '6A12345678901' },
      },
      WEB,
    );

    expect(email.subject).toBe('Voltix : votre commande n° VX-000042 est expédiée');
    expect(email.text).toContain('Colissimo');
    expect(email.text).toContain('6A12345678901');
    expect(email.html).toContain(`${WEB}/account/orders/${order.orderId}`);
  });

  it('leaves out the carrier and the tracking number when the admin gave none', () => {
    const email = renderEmail(
      {
        template: 'ORDER_SHIPPED',
        to: 'a@example.test',
        data: { ...order, carrier: null, trackingNumber: null },
      },
      WEB,
    );

    expect(email.text).toContain('est expédiée');
    expect(email.text).not.toContain('Transporteur');
    expect(email.html).not.toContain('Numéro de suivi');
    expect(email.html).toContain(`${WEB}/account/orders/${order.orderId}`);
  });

  it('renders the refund notice with the amount', () => {
    const email = renderEmail(
      { template: 'REFUND_NOTICE', to: 'a@example.test', data: { ...order, amountCents: 126_290 } },
      WEB,
    );

    expect(email.subject).toBe('Voltix : remboursement de la commande n° VX-000042');
    expect(flat(email.text)).toContain('1 262,90 €');
  });

  it('refuses an unknown template without retrying', () => {
    const unknown = { template: 'NOPE', to: 'a@example.test', data: {} } as unknown as EmailJob;
    expect(() => renderEmail(unknown, WEB)).toThrow(UnrecoverableError);
  });
});
