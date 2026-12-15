import type Stripe from 'stripe';
import { z } from 'zod';

const uuid = z.uuid();

/** The order a Checkout Session was created for. We set both fields at checkout; a session without them is not ours. */
export function orderIdOf(session: Stripe.Checkout.Session): string | undefined {
  const candidate = session.client_reference_id ?? session.metadata?.orderId;
  const parsed = uuid.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

/** The payment behind a paid session. It is an id unless the session was fetched with it expanded. */
export function paymentIntentIdOf(session: Stripe.Checkout.Session): string | undefined {
  const intent = session.payment_intent;
  if (!intent) return undefined;
  return typeof intent === 'string' ? intent : intent.id;
}
