import { createHmac } from 'node:crypto';
import { TEST_ENV } from './test-env';

export type StripeEventBody = { id: string; [key: string]: unknown };

/**
 * A webhook body and the `Stripe-Signature` header Stripe would send for it: `t=<time>,v1=<HMAC-SHA256
 * of "<time>.<body>">`, as documented. The body is a string because the signature covers its exact bytes.
 */
export function signedStripeEvent(
  event: StripeEventBody,
  options: { secret?: string; timestamp?: number } = {},
): { body: string; signature: string } {
  const body = JSON.stringify(event);
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const hmac = createHmac('sha256', options.secret ?? TEST_ENV.STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  return { body, signature: `t=${timestamp},v1=${hmac}` };
}

let counter = 0;

/** A Checkout Session event for an order. */
export function checkoutEvent(
  type: 'checkout.session.completed' | 'checkout.session.expired',
  session: { orderId: string; paymentIntentId?: string; paymentStatus?: 'paid' | 'unpaid' },
  id = `evt_test_${Date.now()}_${(counter += 1)}`,
): StripeEventBody {
  return {
    id,
    object: 'event',
    type,
    data: {
      object: {
        id: `cs_test_${session.orderId}`,
        object: 'checkout.session',
        client_reference_id: session.orderId,
        metadata: { orderId: session.orderId },
        payment_status:
          session.paymentStatus ?? (type === 'checkout.session.completed' ? 'paid' : 'unpaid'),
        payment_intent: session.paymentIntentId ?? null,
      },
    },
  };
}
