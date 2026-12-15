import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orderItems, orders, users } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import type { EmailJob } from '../../infrastructure/mail/email-job';
import { EmailQueue } from '../../infrastructure/mail/email.queue';
import { StripeService } from '../../infrastructure/payments/stripe.service';
import { InventoryService } from '../inventory/inventory.service';
import { buildInvoice, invoiceFilename } from '../invoices/invoice';
import { renderInvoicePdf } from '../invoices/invoice-pdf';
import { OrderLifecycle } from './order-lifecycle';

export const PAID_AFTER_EXPIRY_REFUNDED = 'PAID_AFTER_EXPIRY_REFUNDED';

export type PaymentOutcome =
  | 'PAID'
  | 'PAID_AFTER_EXPIRY'
  | 'REFUNDED_AFTER_EXPIRY'
  | 'ALREADY_HANDLED'
  | 'ORDER_NOT_FOUND'
  | 'EXPIRED'
  | 'NOT_PENDING';

/**
 * What a Stripe payment or a Stripe expiry does to an order. Every change is a conditional update,
 * so a duplicate delivery, two events racing and the expiry job racing a payment all end the same
 * way, and only the caller that wins a change sends its email.
 */
@Injectable()
export class OrderPayments {
  private readonly logger = new Logger(OrderPayments.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly inventory: InventoryService,
    private readonly lifecycle: OrderLifecycle,
    private readonly stripe: StripeService,
    private readonly emails: EmailQueue,
  ) {}

  /** A paid Checkout Session. The stock is already reserved while the order is pending. */
  async recordPayment(orderId: string, paymentIntentId: string): Promise<PaymentOutcome> {
    const paid = await this.db.transaction(async (tx) => {
      const [won] = await tx
        .update(orders)
        .set({
          status: 'PAID',
          paidAt: new Date(),
          stripePaymentIntentId: paymentIntentId,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, orderId), eq(orders.status, 'PENDING_PAYMENT')))
        .returning({ userId: orders.userId });
      if (!won) return false;
      await this.removeBoughtLines(tx, won.userId, orderId);
      return true;
    });
    if (paid) {
      await this.sendConfirmation(orderId);
      return 'PAID';
    }

    const [order] = await this.db
      .select({ status: orders.status, cancelReason: orders.cancelReason })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return 'ORDER_NOT_FOUND';
    if (order.status === 'EXPIRED' || order.status === 'CANCELLED') {
      if (order.cancelReason === PAID_AFTER_EXPIRY_REFUNDED) return 'ALREADY_HANDLED';
      return this.paidAfterExpiry(orderId, paymentIntentId);
    }
    return 'ALREADY_HANDLED';
  }

  /** `checkout.session.expired`. Our own expiry already did the work when it closed the session. */
  async recordExpiry(orderId: string): Promise<PaymentOutcome> {
    const closed = await this.db.transaction((tx) => this.lifecycle.expireIn(tx, orderId));
    return closed.expired ? 'EXPIRED' : 'NOT_PENDING';
  }

  /**
   * The customer paid an order that already lost its stock. If the stock can be taken again, the
   * order is paid after all. If not, the payment is refunded and the order is cancelled.
   */
  private async paidAfterExpiry(orderId: string, paymentIntentId: string): Promise<PaymentOutcome> {
    try {
      const revived = await this.db.transaction(async (tx) => {
        const [won] = await tx
          .update(orders)
          .set({
            status: 'PAID',
            paidAt: new Date(),
            stripePaymentIntentId: paymentIntentId,
            cancelledAt: null,
            cancelReason: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(orders.id, orderId),
              inArray(orders.status, ['EXPIRED', 'CANCELLED']),
              notRefunded(),
            ),
          )
          .returning({ userId: orders.userId });
        if (!won) return false;
        const lines = await tx
          .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId));
        // Throws INSUFFICIENT_STOCK when a unit is gone: the whole transaction, including the change to PAID, is undone.
        await this.inventory.reserve(lines, orderId, tx);
        await this.removeBoughtLines(tx, won.userId, orderId);
        return true;
      });
      if (!revived) return 'ALREADY_HANDLED';
      await this.sendConfirmation(orderId);
      return 'PAID_AFTER_EXPIRY';
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'INSUFFICIENT_STOCK')) throw error;
    }

    // The refund goes first: if the database fails after it, Stripe's retry finds the same refund (same key).
    await this.stripe.refundPayment(paymentIntentId, orderId);
    const [refunded] = await this.db
      .update(orders)
      .set({
        status: 'CANCELLED',
        cancelledAt: sql`coalesce(${orders.cancelledAt}, now())`,
        cancelReason: PAID_AFTER_EXPIRY_REFUNDED,
        stripePaymentIntentId: paymentIntentId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.id, orderId),
          inArray(orders.status, ['EXPIRED', 'CANCELLED']),
          notRefunded(),
        ),
      )
      .returning({ id: orders.id });
    if (!refunded) return 'ALREADY_HANDLED';
    await this.sendRefundNotice(orderId);
    return 'REFUNDED_AFTER_EXPIRY';
  }

  /** The cart is cleared of what was bought, and only of that: other lines stay. */
  private async removeBoughtLines(tx: Transaction, userId: string, orderId: string): Promise<void> {
    await tx.execute(sql`
      delete from cart_items
      where cart_id = (select id from carts where user_id = ${userId}::uuid)
        and variant_id in (select variant_id from order_items where order_id = ${orderId}::uuid)
    `);
  }

  private async sendConfirmation(orderId: string): Promise<void> {
    const loaded = await this.loadForEmail(orderId);
    if (!loaded) return;
    const { order, firstName, items } = loaded;
    const invoice = order.paidAt
      ? buildInvoice({ ...order, paidAt: order.paidAt }, items)
      : undefined;
    await this.enqueue(
      {
        template: 'ORDER_CONFIRMATION',
        to: order.email,
        data: {
          firstName,
          orderId: order.id,
          orderNumber: order.number,
          lines: items.map((item) => ({
            name: item.variantLabel
              ? `${item.productName} (${item.variantLabel})`
              : item.productName,
            quantity: item.quantity,
            unitPriceCents: item.unitPriceCents,
          })),
          subtotalCents: order.subtotalCents,
          shippingCents: order.shippingCents,
          totalCents: order.totalCents,
          vatIncludedCents: order.vatIncludedCents,
          shippingAddress: order.shippingAddress,
          ...(invoice
            ? {
                invoice: {
                  filename: invoiceFilename(invoice),
                  pdfBase64: renderInvoicePdf(invoice).toString('base64'),
                },
              }
            : {}),
        },
      },
      `order-confirmation-${orderId}`,
    );
  }

  private async sendRefundNotice(orderId: string): Promise<void> {
    const loaded = await this.loadForEmail(orderId);
    if (!loaded) return;
    const { order, firstName } = loaded;
    await this.enqueue(
      {
        template: 'REFUND_NOTICE',
        to: order.email,
        data: {
          firstName,
          orderId: order.id,
          orderNumber: order.number,
          amountCents: order.totalCents,
        },
      },
      `refund-notice-${orderId}`,
    );
  }

  private async loadForEmail(orderId: string) {
    const [row] = await this.db
      .select({ order: orders, firstName: users.firstName })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(eq(orders.id, orderId));
    if (!row) return undefined;
    const items = await this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
    return { order: row.order, firstName: row.firstName, items };
  }

  /**
   * The order is already changed and committed, and a webhook retry could not send the email again
   * (only the caller that wins the change does). So a failing queue is logged, not retried.
   */
  private async enqueue(job: EmailJob, dedupeKey: string): Promise<void> {
    try {
      await this.emails.enqueue(job, dedupeKey);
    } catch (error) {
      this.logger.error(
        `Could not queue ${job.template} (${dedupeKey}): ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }
}

/** Not an order that a refund already settled. */
function notRefunded() {
  return or(isNull(orders.cancelReason), ne(orders.cancelReason, PAID_AFTER_EXPIRY_REFUNDED));
}
