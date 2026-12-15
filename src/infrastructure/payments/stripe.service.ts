import { Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import { buildSessionParams, type CheckoutSessionInput } from './checkout-session-params';

export interface CheckoutSession {
  id: string;
  url: string;
}

/**
 * The only code that talks to Stripe. The SDK pins its own API version, so none is passed here.
 * Tests replace this class with a fake: no test ever calls Stripe.
 */
@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);
  private readonly stripe: Stripe;

  constructor(private readonly config: AppConfig) {
    this.stripe = new Stripe(config.stripeSecretKey, { timeout: 15_000, maxNetworkRetries: 1 });
  }

  /** The idempotency key makes a repeated call for the same order return the same session. */
  async createCheckoutSession(input: CheckoutSessionInput): Promise<CheckoutSession> {
    try {
      const session = await this.stripe.checkout.sessions.create(
        buildSessionParams(input, this.config.webOrigin, new Date()),
        { idempotencyKey: `checkout-session-${input.orderId}` },
      );
      if (!session.url) throw new Error('Stripe returned a session without a URL');
      return { id: session.id, url: session.url };
    } catch (error) {
      this.logger.error(
        `Could not create the checkout session of order ${input.orderId}: ${describe(error)}`,
      );
      throw new AppError(
        'PAYMENT_PROVIDER_ERROR',
        502,
        'The payment provider is unavailable, please try again',
      );
    }
  }

  /** The payment page address of a session that is still open, or null once it is not. */
  async openSessionUrl(sessionId: string): Promise<string | null> {
    try {
      const session = await this.stripe.checkout.sessions.retrieve(sessionId);
      return session.status === 'open' ? session.url : null;
    } catch (error) {
      this.logger.error(`Could not read checkout session ${sessionId}: ${describe(error)}`);
      throw new AppError(
        'PAYMENT_PROVIDER_ERROR',
        502,
        'The payment provider is unavailable, please try again',
      );
    }
  }

  /**
   * Gives the customer back what a paid-after-expiry order cost. The key makes a repeated call for
   * the same order return the same refund; a payment that is already fully refunded counts as done.
   */
  async refundPayment(paymentIntentId: string, orderId: string): Promise<void> {
    try {
      await this.stripe.refunds.create(
        { payment_intent: paymentIntentId, metadata: { orderId } },
        { idempotencyKey: `refund-${orderId}` },
      );
    } catch (error) {
      if (error instanceof Stripe.errors.StripeError && error.code === 'charge_already_refunded')
        return;
      this.logger.error(`Could not refund the payment of order ${orderId}: ${describe(error)}`);
      throw new AppError('PAYMENT_PROVIDER_ERROR', 502, 'The refund could not be created');
    }
  }

  /**
   * Closes a session so the customer cannot pay for an order that no longer holds its stock.
   * Best effort: a session that is already closed or paid is not an error here, and the webhook
   * (Phase 12) handles a payment that still gets through.
   */
  async expireCheckoutSession(sessionId: string): Promise<void> {
    try {
      await this.stripe.checkout.sessions.expire(sessionId);
    } catch (error) {
      this.logger.warn(`Could not expire checkout session ${sessionId}: ${describe(error)}`);
    }
  }
}

/** Only the error's name and code: its message can echo request details. */
function describe(error: unknown): string {
  if (error instanceof Stripe.errors.StripeError) return `${error.type} ${error.code ?? ''}`.trim();
  return error instanceof Error ? error.name : 'unknown error';
}
