import { VAT_RATE_PERCENT } from './cart.constants';
import type { CartTotals } from './cart.types';

export interface ShippingRules {
  shippingFeeCents: number;
  freeShippingThresholdCents: number;
}

/**
 * Prices include VAT. The VAT inside the total is rounded once, on the whole total:
 * `round(total * 20 / 120)`. That is the only rounding rule; lines never carry their own VAT.
 */
export function computeTotals(subtotalCents: number, rules: ShippingRules): CartTotals {
  // An empty cart ships nothing, so it costs nothing.
  const free = subtotalCents === 0 || subtotalCents >= rules.freeShippingThresholdCents;
  const shippingCents = free ? 0 : rules.shippingFeeCents;
  const totalCents = subtotalCents + shippingCents;
  return {
    subtotalCents,
    shippingCents,
    vatIncludedCents: Math.round((totalCents * VAT_RATE_PERCENT) / (100 + VAT_RATE_PERCENT)),
    totalCents,
    freeShippingRemainingCents: Math.max(0, rules.freeShippingThresholdCents - subtotalCents),
  };
}
