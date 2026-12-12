import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AddressSnapshot } from './address-snapshot';
import { id, instant, timestamps } from './columns';
import { orderStatus } from './enums';
import { users } from './users.table';

export const orderNumberSequence = pgSequence('order_number_seq');

export const orders = pgTable(
  'orders',
  {
    id,
    number: text('number').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: orderStatus('status').notNull().default('PENDING_PAYMENT'),
    subtotalCents: integer('subtotal_cents').notNull(),
    shippingCents: integer('shipping_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
    vatIncludedCents: integer('vat_included_cents').notNull(),
    currency: text('currency').notNull().default('EUR'),
    email: text('email').notNull(),
    shippingAddress: jsonb('shipping_address').$type<AddressSnapshot>().notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    stripeCheckoutSessionId: text('stripe_checkout_session_id').unique(),
    stripePaymentIntentId: text('stripe_payment_intent_id'),
    expiresAt: instant('expires_at').notNull(),
    paidAt: instant('paid_at'),
    shippedAt: instant('shipped_at'),
    deliveredAt: instant('delivered_at'),
    cancelledAt: instant('cancelled_at'),
    cancelReason: text('cancel_reason'),
    carrier: text('carrier'),
    trackingNumber: text('tracking_number'),
    ...timestamps,
  },
  (t) => [
    unique('orders_user_idempotency_uq').on(t.userId, t.idempotencyKey),
    // The guard against two parallel checkouts by one user.
    uniqueIndex('orders_user_pending_uq')
      .on(t.userId)
      .where(sql`${t.status} = 'PENDING_PAYMENT'`),
    // Order history, then the expiry sweep and the admin status filter.
    index('orders_user_created_idx').on(t.userId, t.createdAt.desc()),
    index('orders_status_expiry_idx').on(t.status, t.expiresAt),
    check('orders_currency_eur', sql`${t.currency} = 'EUR'`),
    check('orders_total_matches', sql`${t.totalCents} = ${t.subtotalCents} + ${t.shippingCents}`),
  ],
);
