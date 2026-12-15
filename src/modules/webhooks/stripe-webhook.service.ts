import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { paymentEvents } from '../../database/schema';
import { OrderPayments, type PaymentOutcome } from '../orders/order-payments.service';
import { orderIdOf, paymentIntentIdOf } from './stripe-event';

/** What the event log keeps in `outcome`: what the event did, or why it did nothing. */
type EventOutcome = PaymentOutcome | 'IGNORED' | 'IGNORED_UNPAID' | 'IGNORED_NO_ORDER';

@Injectable()
export class StripeWebhookService {
  private readonly logger = new Logger(StripeWebhookService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly payments: OrderPayments,
  ) {}

  /**
   * Stores the event first, then acts on it. An event that cannot be stored is not acknowledged
   * (the error becomes a 500), so Stripe sends it again. An event that was stored but not finished
   * is processed again on the next delivery: every change below is a conditional update.
   */
  async process(event: Stripe.Event): Promise<void> {
    const [stored] = await this.db
      .insert(paymentEvents)
      .values({ id: event.id, type: event.type })
      .onConflictDoNothing()
      .returning({ id: paymentEvents.id });
    if (!stored) {
      const [known] = await this.db
        .select({ processedAt: paymentEvents.processedAt })
        .from(paymentEvents)
        .where(eq(paymentEvents.id, event.id));
      if (known?.processedAt) return;
    }

    let outcome: EventOutcome;
    try {
      outcome = await this.dispatch(event);
    } catch (error) {
      this.logger.error(
        `Stripe event ${event.id} (${event.type}) failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new AppError(
        'INTERNAL_ERROR',
        500,
        'The event could not be processed, it will be delivered again',
      );
    }

    // The first delivery to finish writes the outcome: a duplicate that finishes later must not overwrite it.
    await this.db
      .update(paymentEvents)
      .set({ processedAt: new Date(), outcome })
      .where(and(eq(paymentEvents.id, event.id), isNull(paymentEvents.processedAt)));
    this.logger.log(`Stripe event ${event.id} (${event.type}): ${outcome}`);
  }

  private async dispatch(event: Stripe.Event): Promise<EventOutcome> {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        // A payment that is not confirmed yet (a delayed method) is not a paid order.
        if (session.payment_status !== 'paid') return 'IGNORED_UNPAID';
        const orderId = orderIdOf(session);
        if (!orderId) return 'IGNORED_NO_ORDER';
        const paymentIntentId = paymentIntentIdOf(session);
        if (!paymentIntentId) throw new Error('A paid session has no payment intent');
        return this.payments.recordPayment(orderId, paymentIntentId);
      }
      case 'checkout.session.expired': {
        const orderId = orderIdOf(event.data.object);
        return orderId ? this.payments.recordExpiry(orderId) : 'IGNORED_NO_ORDER';
      }
      default:
        return 'IGNORED';
    }
  }
}
