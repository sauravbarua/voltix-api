import { computeTotals } from './cart-totals';

const rules = { shippingFeeCents: 490, freeShippingThresholdCents: 5000 };

describe('computeTotals', () => {
  it('charges the shipping fee below the threshold', () => {
    expect(computeTotals(4999, rules)).toEqual({
      subtotalCents: 4999,
      shippingCents: 490,
      totalCents: 5489,
      vatIncludedCents: 915,
      freeShippingRemainingCents: 1,
    });
  });

  it('ships for free at the threshold exactly, and above it', () => {
    expect(computeTotals(5000, rules)).toMatchObject({
      shippingCents: 0,
      totalCents: 5000,
      freeShippingRemainingCents: 0,
    });
    expect(computeTotals(12000, rules)).toMatchObject({
      shippingCents: 0,
      freeShippingRemainingCents: 0,
    });
  });

  it('costs nothing when empty, and still says how far free shipping is', () => {
    expect(computeTotals(0, rules)).toEqual({
      subtotalCents: 0,
      shippingCents: 0,
      totalCents: 0,
      vatIncludedCents: 0,
      freeShippingRemainingCents: 5000,
    });
  });

  it('rounds the VAT once, on the whole total, half up', () => {
    // 1000 * 20 / 120 = 166.67 -> 167, with shipping 490 on top: 1490 -> 248.33 -> 248
    expect(computeTotals(1000, { ...rules, shippingFeeCents: 0 }).vatIncludedCents).toBe(167);
    expect(computeTotals(1000, rules).vatIncludedCents).toBe(248);
    // 3 * 20 / 120 = 0.5 -> 1
    expect(computeTotals(3, { ...rules, shippingFeeCents: 0 }).vatIncludedCents).toBe(1);
  });

  it('follows the configured fee and threshold', () => {
    expect(
      computeTotals(1000, { shippingFeeCents: 0, freeShippingThresholdCents: 0 }),
    ).toMatchObject({
      shippingCents: 0,
      freeShippingRemainingCents: 0,
    });
    expect(
      computeTotals(1000, { shippingFeeCents: 700, freeShippingThresholdCents: 20000 }),
    ).toMatchObject({
      shippingCents: 700,
      totalCents: 1700,
      freeShippingRemainingCents: 19000,
    });
  });
});
