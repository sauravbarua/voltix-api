import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../../database/database.type';
import { orders } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import { StripeService } from '../../infrastructure/payments/stripe.service';
import { InventoryService } from '../inventory/inventory.service';

/** An order whose Stripe session was never stored is a checkout that crashed: this long is enough to be sure. */
const NO_SESSION_GRACE_MINUTES = 2;
const SWEEP_BATCH = 100;

/**
 * The one place a pending order stops waiting. Every way out (time is up, the customer cancels,
 * a new checkout replaces it, Stripe failed) is the same two steps in one transaction: the
 * conditional update from PENDING_PAYMENT, then the stock release. Only the caller that wins the
 * update releases, so the stock comes back exactly once however many of them race.
 */
@Injectable()
export class OrderLifecycle {
  private readonly logger = new Logger(OrderLifecycle.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly inventory: InventoryService,
    private readonly stripe: StripeService,
  ) {}

  /** Time is up, or checkout failed. False when the order was not pending any more. */
  async expire(orderId: string): Promise<boolean> {
    const closed = await this.db.transaction((tx) => this.expireIn(tx, orderId));
    if (closed.expired && closed.sessionId)
      await this.stripe.expireCheckoutSession(closed.sessionId);
    return closed.expired;
  }

  /**
   * Same, inside the caller's transaction. The caller closes the Stripe session after its commit
   * (`closeSession`), so a rollback never leaves a live order with a dead payment page.
   */
  async expireIn(
    tx: Transaction,
    orderId: string,
  ): Promise<{ expired: boolean; sessionId: string | null }> {
    return this.leavePending(tx, and(eq(orders.id, orderId)), { status: 'EXPIRED' });
  }

  /** The customer's own cancel. False when the order is not theirs or not pending. */
  async cancel(orderId: string, userId: string): Promise<boolean> {
    const closed = await this.db.transaction((tx) =>
      this.leavePending(tx, and(eq(orders.id, orderId), eq(orders.userId, userId)), {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: 'CUSTOMER_CANCELLED',
      }),
    );
    if (closed.expired && closed.sessionId)
      await this.stripe.expireCheckoutSession(closed.sessionId);
    return closed.expired;
  }

  closeSession(sessionId: string): Promise<void> {
    return this.stripe.expireCheckoutSession(sessionId);
  }

  /**
   * Safety net for the delayed jobs: pending orders past their time, and orders that never got a
   * Stripe session. Returns how many it expired.
   */
  async expireStale(): Promise<number> {
    const stale = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.status, 'PENDING_PAYMENT'),
          or(
            lt(orders.expiresAt, sql`now()`),
            and(
              isNull(orders.stripeCheckoutSessionId),
              lt(orders.createdAt, sql`now() - make_interval(mins => ${NO_SESSION_GRACE_MINUTES})`),
            ),
          ),
        ),
      )
      .orderBy(orders.expiresAt)
      .limit(SWEEP_BATCH);

    let expired = 0;
    for (const { id } of stale) {
      try {
        if (await this.expire(id)) expired += 1;
      } catch (error) {
        // One bad order must not stop the others: the next run tries it again.
        this.logger.error(
          `Could not expire order ${id}: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      }
    }
    return expired;
  }

  private async leavePending(
    tx: Transaction,
    match: ReturnType<typeof and>,
    change: Partial<typeof orders.$inferInsert> & { status: 'EXPIRED' | 'CANCELLED' },
  ): Promise<{ expired: boolean; sessionId: string | null }> {
    const [won] = await tx
      .update(orders)
      .set({ ...change, updatedAt: new Date() })
      .where(and(match, eq(orders.status, 'PENDING_PAYMENT')))
      .returning({ id: orders.id, sessionId: orders.stripeCheckoutSessionId });
    if (!won) return { expired: false, sessionId: null };
    await this.inventory.release(won.id, tx);
    return { expired: true, sessionId: won.sessionId };
  }
}
