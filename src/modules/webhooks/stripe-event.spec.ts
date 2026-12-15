import type Stripe from 'stripe';
import { orderIdOf, paymentIntentIdOf } from './stripe-event';

const ORDER_ID = 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90';
const session = (overrides: object) => overrides as Stripe.Checkout.Session;

describe('orderIdOf', () => {
  it('reads the client reference, then the metadata', () => {
    expect(orderIdOf(session({ client_reference_id: ORDER_ID }))).toBe(ORDER_ID);
    expect(orderIdOf(session({ client_reference_id: null, metadata: { orderId: ORDER_ID } }))).toBe(
      ORDER_ID,
    );
  });

  it('refuses a session that does not name an order, or names something that is not an id', () => {
    expect(orderIdOf(session({ client_reference_id: null, metadata: {} }))).toBeUndefined();
    expect(orderIdOf(session({ client_reference_id: 'not-a-uuid' }))).toBeUndefined();
    expect(orderIdOf(session({ client_reference_id: null, metadata: null }))).toBeUndefined();
  });
});

describe('paymentIntentIdOf', () => {
  it('accepts an id or an expanded object', () => {
    expect(paymentIntentIdOf(session({ payment_intent: 'pi_1' }))).toBe('pi_1');
    expect(paymentIntentIdOf(session({ payment_intent: { id: 'pi_2' } }))).toBe('pi_2');
  });

  it('is undefined when there is no payment', () => {
    expect(paymentIntentIdOf(session({ payment_intent: null }))).toBeUndefined();
  });
});
