import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, sql } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { hasPgCode, PG_LOCK_NOT_AVAILABLE, PG_UNIQUE_VIOLATION } from '../../common/pg-error';
import { AppConfig } from '../../config/app.config';
import type { Database } from '../../database/database.type';
import { addresses, type AddressSnapshot, orderItems, orders, users } from '../../database/schema';
import type { CheckoutSessionItem } from '../../infrastructure/payments/checkout-session-params';
import { StripeService } from '../../infrastructure/payments/stripe.service';
import { CartService } from '../cart/cart.service';
import { CategoriesService } from '../categories/categories.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrderLifecycle } from '../orders/order-lifecycle';
import { nextOrderNumber } from '../orders/order-number';
import type { Order } from '../orders/order.types';
import { OrdersQueue } from '../orders/orders.queue';
import { OrdersService } from '../orders/orders.service';

export interface CheckoutResult {
  order: Order;
  /** Null when there is nothing to pay any more: the order is no longer waiting, or its session is closed. */
  checkoutUrl: string | null;
  /** False when the idempotency key had already created this order. */
  created: boolean;
}

interface PlacedOrder {
  orderId: string;
  expiresAt: Date;
  email: string;
  items: CheckoutSessionItem[];
  shippingCents: number;
  /** The Stripe session of the pending order this one replaced, to close after the commit. */
  replacedSessionId: string | null;
}

const inProgress = () =>
  new AppError('CHECKOUT_IN_PROGRESS', 409, 'A checkout is already in progress for this account');

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly cart: CartService,
    private readonly categories: CategoriesService,
    private readonly inventory: InventoryService,
    private readonly lifecycle: OrderLifecycle,
    private readonly orders: OrdersService,
    private readonly ordersQueue: OrdersQueue,
    private readonly stripe: StripeService,
    private readonly config: AppConfig,
  ) {}

  async checkout(
    user: AuthUser,
    input: { shippingAddressId: string; idempotencyKey: string },
  ): Promise<CheckoutResult> {
    const existing = await this.findByKey(user.id, input.idempotencyKey);
    if (existing) return this.replay(user.id, existing);

    let placed: PlacedOrder;
    try {
      placed = await this.place(user, input);
    } catch (error) {
      // The cart row is locked without waiting: a refused lock means another checkout of this user is running.
      if (hasPgCode(error, PG_LOCK_NOT_AVAILABLE)) throw inProgress();
      if (hasPgCode(error, PG_UNIQUE_VIOLATION)) {
        // The same key finished between our lookup and our insert: that is a replay, not a conflict.
        const winner = await this.findByKey(user.id, input.idempotencyKey);
        if (winner) return this.replay(user.id, winner);
        throw inProgress();
      }
      throw error;
    }
    return this.pay(user, placed);
  }

  /** One transaction: the order, its snapshots and its stock reservation exist together or not at all. */
  private async place(
    user: AuthUser,
    input: { shippingAddressId: string; idempotencyKey: string },
  ): Promise<PlacedOrder> {
    // Read before the transaction opens: see CartService.lockForCheckout.
    const index = await this.categories.loadIndex();
    return this.db.transaction(async (tx) => {
      const [account] = await tx
        .select({ emailVerifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, user.id));
      if (!account?.emailVerifiedAt) {
        throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Verify your email address before paying');
      }
      const [address] = await tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, input.shippingAddressId), eq(addresses.userId, user.id)));
      if (!address) throw AppError.notFound('Address not found');

      // Locks the cart row: from here this user's checkouts run one at a time.
      const cart = await this.cart.lockForCheckout(tx, user.id, index);
      if (cart.lines.length === 0) throw new AppError('CART_EMPTY', 409, 'Your cart is empty');
      const unavailable = cart.lines.filter((line) => line.issue === 'UNAVAILABLE');
      if (unavailable.length > 0) {
        throw new AppError('VARIANT_UNAVAILABLE', 409, 'Some items are no longer available', {
          variantIds: unavailable.map((line) => line.variantId),
        });
      }

      // A new checkout replaces the one still waiting for payment: its stock goes back first.
      const [pending] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.userId, user.id), eq(orders.status, 'PENDING_PAYMENT')));
      const replaced = pending ? await this.lifecycle.expireIn(tx, pending.id) : null;

      const snapshot: AddressSnapshot = {
        firstName: address.firstName,
        lastName: address.lastName,
        line1: address.line1,
        line2: address.line2,
        postalCode: address.postalCode,
        city: address.city,
        country: 'FR',
        phone: address.phone,
      };
      const [order] = await tx
        .insert(orders)
        .values({
          number: nextOrderNumber,
          userId: user.id,
          subtotalCents: cart.totals.subtotalCents,
          shippingCents: cart.totals.shippingCents,
          totalCents: cart.totals.totalCents,
          vatIncludedCents: cart.totals.vatIncludedCents,
          email: user.email,
          shippingAddress: snapshot,
          idempotencyKey: input.idempotencyKey,
          expiresAt: sql`now() + make_interval(mins => ${this.config.checkoutReservationMinutes})`,
        })
        .returning({ id: orders.id, expiresAt: orders.expiresAt });
      await tx.insert(orderItems).values(
        cart.lines.map((line) => ({
          orderId: order.id,
          variantId: line.variantId,
          productId: line.productId,
          productName: line.productName,
          productSlug: line.productSlug,
          variantLabel: line.variantLabel,
          sku: line.sku,
          imagePublicId: line.image?.publicId ?? null,
          unitPriceCents: line.unitPriceCents,
          quantity: line.quantity,
          lineTotalCents: line.lineTotalCents,
        })),
      );
      // The order row exists first: the stock movements point at it.
      await this.inventory.reserve(
        cart.lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
        order.id,
        tx,
      );

      return {
        orderId: order.id,
        expiresAt: order.expiresAt,
        email: user.email,
        items: cart.lines.map((line) => ({
          name: line.variantLabel ? `${line.productName} (${line.variantLabel})` : line.productName,
          unitAmountCents: line.unitPriceCents,
          quantity: line.quantity,
        })),
        shippingCents: cart.totals.shippingCents,
        replacedSessionId: replaced?.sessionId ?? null,
      };
    });
  }

  /** After the commit: the payment page. If Stripe fails, the order must not keep holding the stock. */
  private async pay(user: AuthUser, placed: PlacedOrder): Promise<CheckoutResult> {
    let session: { id: string; url: string };
    try {
      session = await this.stripe.createCheckoutSession({
        orderId: placed.orderId,
        email: placed.email,
        items: placed.items,
        shippingCents: placed.shippingCents,
        expiresAt: placed.expiresAt,
      });
    } catch (error) {
      await this.giveUp(placed.orderId);
      throw error;
    }

    try {
      const stored = await this.db
        .update(orders)
        .set({ stripeCheckoutSessionId: session.id })
        .where(and(eq(orders.id, placed.orderId), eq(orders.status, 'PENDING_PAYMENT')))
        .returning({ id: orders.id });
      // Nothing stored: the sweep expired the order while Stripe was slow. Its payment page must not stay open.
      if (stored.length === 0) throw new Error('The order expired before its session was stored');
    } catch (error) {
      this.logger.error(
        `Could not store the session of order ${placed.orderId}: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      await this.lifecycle.closeSession(session.id);
      await this.giveUp(placed.orderId);
      throw new AppError(
        'PAYMENT_PROVIDER_ERROR',
        502,
        'The payment could not be started, please try again',
      );
    }

    if (placed.replacedSessionId) await this.lifecycle.closeSession(placed.replacedSessionId);
    await this.ordersQueue.scheduleExpiry(placed.orderId, placed.expiresAt);
    return {
      order: await this.orders.get(user.id, placed.orderId),
      checkoutUrl: session.url,
      created: true,
    };
  }

  /** Expires the order and gives its stock back. If even that fails, the housekeeping sweep does it. */
  private async giveUp(orderId: string): Promise<void> {
    try {
      await this.lifecycle.expire(orderId);
    } catch (error) {
      this.logger.error(
        `Could not expire order ${orderId}, the sweep will: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }

  private async findByKey(userId: string, idempotencyKey: string) {
    const [order] = await this.db
      .select({ id: orders.id, status: orders.status, sessionId: orders.stripeCheckoutSessionId })
      .from(orders)
      .where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, idempotencyKey)));
    return order;
  }

  private async replay(
    userId: string,
    found: { id: string; status: string; sessionId: string | null },
  ): Promise<CheckoutResult> {
    let checkoutUrl: string | null = null;
    if (found.status === 'PENDING_PAYMENT') {
      // The first request has not stored its session yet: it is still running (or it crashed and the sweep will clean up).
      if (!found.sessionId) throw inProgress();
      checkoutUrl = await this.stripe.openSessionUrl(found.sessionId);
    }
    return { order: await this.orders.get(userId, found.id), checkoutUrl, created: false };
  }
}
