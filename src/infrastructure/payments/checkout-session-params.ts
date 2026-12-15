import type Stripe from 'stripe';
import { links } from '../mail/links';

export interface CheckoutSessionItem {
  name: string;
  unitAmountCents: number;
  quantity: number;
}

export interface CheckoutSessionInput {
  orderId: string;
  email: string;
  items: CheckoutSessionItem[];
  shippingCents: number;
  /** The order's expiry: when the stock reservation ends. */
  expiresAt: Date;
}

// Stripe accepts an expiry from 30 minutes to 24 hours after the session is created. The session
// is created a moment after the order, so an order that expires in exactly 30 minutes would be
// refused: the session lives a little longer and the order's expiry job closes it on time.
const MIN_SESSION_LIFETIME_MS = 31 * 60 * 1000;

export function buildSessionParams(
  input: CheckoutSessionInput,
  webOrigin: string,
  now: Date,
): Stripe.Checkout.SessionCreateParams {
  const expiresAtMs = Math.max(input.expiresAt.getTime(), now.getTime() + MIN_SESSION_LIFETIME_MS);
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = input.items.map((item) => ({
    quantity: item.quantity,
    price_data: {
      currency: 'eur',
      unit_amount: item.unitAmountCents,
      product_data: { name: item.name },
    },
  }));
  // The shipping fee is a line of its own, so the Stripe total equals the order total.
  if (input.shippingCents > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: 'eur',
        unit_amount: input.shippingCents,
        product_data: { name: 'Livraison' },
      },
    });
  }
  return {
    mode: 'payment',
    locale: 'fr',
    client_reference_id: input.orderId,
    metadata: { orderId: input.orderId },
    customer_email: input.email,
    expires_at: Math.floor(expiresAtMs / 1000),
    success_url: links.checkoutSuccess(webOrigin, input.orderId),
    cancel_url: links.cart(webOrigin),
    line_items: lineItems,
  };
}
