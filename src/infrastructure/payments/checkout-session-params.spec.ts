import { buildSessionParams, type CheckoutSessionInput } from './checkout-session-params';

const origin = 'https://voltix.example.test';
const now = new Date('2026-12-15T10:00:00Z');
const minutes = (count: number) => new Date(now.getTime() + count * 60_000);

const input = (overrides: Partial<CheckoutSessionInput> = {}): CheckoutSessionInput => ({
  orderId: 'order-1',
  email: 'camille@example.test',
  items: [
    { name: 'Phone (256 Go · Noir)', unitAmountCents: 79900, quantity: 1 },
    { name: 'Cable', unitAmountCents: 1500, quantity: 2 },
  ],
  shippingCents: 0,
  expiresAt: minutes(60),
  ...overrides,
});

describe('buildSessionParams', () => {
  it('describes a one-time payment in euros that the order id and email identify', () => {
    const params = buildSessionParams(input(), origin, now);

    expect(params).toMatchObject({
      mode: 'payment',
      client_reference_id: 'order-1',
      metadata: { orderId: 'order-1' },
      customer_email: 'camille@example.test',
      success_url: 'https://voltix.example.test/account/orders/order-1?checkout=success',
      cancel_url: 'https://voltix.example.test/cart',
    });
    expect(params.line_items).toEqual([
      {
        quantity: 1,
        price_data: {
          currency: 'eur',
          unit_amount: 79900,
          product_data: { name: 'Phone (256 Go · Noir)' },
        },
      },
      {
        quantity: 2,
        price_data: { currency: 'eur', unit_amount: 1500, product_data: { name: 'Cable' } },
      },
    ]);
  });

  it('adds the shipping fee as a line of its own only when there is one', () => {
    expect(buildSessionParams(input(), origin, now).line_items).toHaveLength(2);

    const paid = buildSessionParams(input({ shippingCents: 490 }), origin, now).line_items ?? [];

    expect(paid).toHaveLength(3);
    expect(paid[2]).toEqual({
      quantity: 1,
      price_data: { currency: 'eur', unit_amount: 490, product_data: { name: 'Livraison' } },
    });
  });

  it('adds up to the order total: items and shipping', () => {
    const lines = buildSessionParams(input({ shippingCents: 490 }), origin, now).line_items ?? [];
    const total = lines.reduce(
      (sum, line) => sum + (line.price_data?.unit_amount ?? 0) * (line.quantity ?? 0),
      0,
    );

    expect(total).toBe(79900 + 2 * 1500 + 490);
  });

  it('expires the session with the order when that is far enough away, in epoch seconds', () => {
    expect(buildSessionParams(input({ expiresAt: minutes(120) }), origin, now).expires_at).toBe(
      Math.floor(minutes(120).getTime() / 1000),
    );
  });

  it('keeps the session at least 31 minutes long, because Stripe refuses less than 30', () => {
    const params = buildSessionParams(input({ expiresAt: minutes(30) }), origin, now);

    expect(params.expires_at).toBe(Math.floor(minutes(31).getTime() / 1000));
  });
});
