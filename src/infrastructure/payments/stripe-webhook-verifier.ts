import { Injectable } from '@nestjs/common';
import Stripe from 'stripe';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';

/**
 * Checks that a webhook really comes from Stripe. It makes no network call, which is why tests use
 * the real one with a signed payload and replace only `StripeService`.
 */
@Injectable()
export class StripeWebhookVerifier {
  private readonly stripe: Stripe;

  constructor(private readonly config: AppConfig) {
    this.stripe = new Stripe(config.stripeSecretKey);
  }

  /**
   * `rawBody` must be the bytes Stripe sent: parsed and re-serialized JSON fails the check. The
   * default tolerance (5 minutes) refuses a replayed request. Any failure is a plain 400.
   */
  verify(rawBody: Buffer, signature: string): Stripe.Event {
    try {
      return this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.config.stripeWebhookSecret,
      );
    } catch {
      throw new AppError('BAD_REQUEST', 400, 'Invalid webhook signature');
    }
  }
}
