import type Stripe from 'stripe';
import { AppError } from '../../src/common/errors/app-error';
import {
  buildSessionParams,
  type CheckoutSessionInput,
} from '../../src/infrastructure/payments/checkout-session-params';

interface FakeSession {
  id: string;
  url: string;
  open: boolean;
  params: Stripe.Checkout.SessionCreateParams;
}

/**
 * Stands in for StripeService, so no test ever calls Stripe. It builds the real session
 * parameters, so a wrong parameter still fails a test, and it remembers every session.
 */
export class FakeStripe {
  readonly sessions = new Map<string, FakeSession>();
  readonly created: CheckoutSessionInput[] = [];
  /** Session ids closed through `expireCheckoutSession`, in order. */
  readonly expired: string[] = [];
  readonly refunds: { paymentIntentId: string; orderId: string }[] = [];
  /** The next `createCheckoutSession` call fails like a Stripe outage. */
  failNextCreate = false;
  private counter = 0;

  createCheckoutSession(input: CheckoutSessionInput): Promise<{ id: string; url: string }> {
    if (this.failNextCreate) {
      this.failNextCreate = false;
      return Promise.reject(
        new AppError(
          'PAYMENT_PROVIDER_ERROR',
          502,
          'The payment provider is unavailable, please try again',
        ),
      );
    }
    this.counter += 1;
    const id = `cs_test_fake_${this.counter}`;
    const session = {
      id,
      url: `https://checkout.stripe.test/c/pay/${id}`,
      open: true,
      params: buildSessionParams(input, 'http://localhost:3000', new Date()),
    };
    this.sessions.set(id, session);
    this.created.push(input);
    return Promise.resolve({ id, url: session.url });
  }

  openSessionUrl(sessionId: string): Promise<string | null> {
    const session = this.sessions.get(sessionId);
    return Promise.resolve(session?.open ? session.url : null);
  }

  expireCheckoutSession(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) session.open = false;
    this.expired.push(sessionId);
    return Promise.resolve();
  }

  refundPayment(paymentIntentId: string, orderId: string): Promise<void> {
    this.refunds.push({ paymentIntentId, orderId });
    return Promise.resolve();
  }
}
