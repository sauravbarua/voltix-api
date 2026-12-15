import type { orderItems, orders } from '../../database/schema';
import { toOrder } from './to-order';

type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;

const created = new Date('2026-12-15T08:00:00Z');
const expires = new Date('2026-12-15T08:30:00Z');

const order = (overrides: Partial<OrderRow> = {}): OrderRow =>
  ({
    id: 'order-1',
    number: 'VX-2026-000001',
    status: 'PENDING_PAYMENT',
    subtotalCents: 3000,
    shippingCents: 490,
    totalCents: 3490,
    vatIncludedCents: 582,
    shippingAddress: { firstName: 'Camille', country: 'FR' },
    createdAt: created,
    updatedAt: created,
    expiresAt: expires,
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    carrier: null,
    trackingNumber: null,
    ...overrides,
  }) as OrderRow;

const item = (overrides: Partial<ItemRow> = {}): ItemRow =>
  ({
    id: 'item-1',
    productId: 'product-1',
    productName: 'Casque',
    productSlug: 'casque',
    variantLabel: 'Noir',
    sku: 'CAS-NOIR',
    imagePublicId: 'voltix/casque',
    unitPriceCents: 1500,
    quantity: 2,
    lineTotalCents: 3000,
    ...overrides,
  }) as ItemRow;

describe('toOrder', () => {
  it('shows a pending order with its expiry, and lets the customer cancel it', () => {
    const result = toOrder(order(), [item()], new Set());

    expect(result).toMatchObject({
      status: 'PENDING_PAYMENT',
      expiresAt: '2026-12-15T08:30:00.000Z',
      paidAt: null,
      canCancel: true,
      tracking: null,
    });
    expect(result.items[0]).toMatchObject({
      image: { publicId: 'voltix/casque', alt: 'Casque' },
      lineTotalCents: 3000,
      canReview: false,
    });
  });

  it('hides the expiry once the order is no longer waiting for payment', () => {
    const result = toOrder(order({ status: 'EXPIRED' }), [item()], new Set());

    expect(result).toMatchObject({ expiresAt: null, canCancel: false });
  });

  it('has no image when the snapshot has none', () => {
    expect(toOrder(order(), [item({ imagePublicId: null })], new Set()).items[0].image).toBeNull();
  });

  it('allows a review on a paid order until the customer has reviewed the product', () => {
    const paid = order({ status: 'PAID', paidAt: created });

    expect(toOrder(paid, [item()], new Set()).items[0].canReview).toBe(true);
    expect(toOrder(paid, [item()], new Set(['product-1'])).items[0].canReview).toBe(false);
    expect(toOrder(order({ status: 'CANCELLED' }), [item()], new Set()).items[0].canReview).toBe(
      false,
    );
  });

  it('returns tracking once a carrier or a number is known', () => {
    const shipped = order({ status: 'SHIPPED', carrier: 'Colissimo', trackingNumber: null });

    expect(toOrder(shipped, [item()], new Set()).tracking).toEqual({
      carrier: 'Colissimo',
      trackingNumber: null,
    });
  });
});
