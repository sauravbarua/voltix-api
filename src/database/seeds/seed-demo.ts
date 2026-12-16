import { and, asc, eq, gte, inArray } from 'drizzle-orm';
import type { Env } from '../../config/env.schema';
import { computeTotals } from '../../modules/cart/cart-totals';
import { variantLabels } from '../../modules/catalog/variant-label';
import { InventoryService } from '../../modules/inventory/inventory.service';
import { nextOrderNumber } from '../../modules/orders/order-number';
import { lockProduct, recomputeRating } from '../../modules/reviews/rating-aggregate';
import type { Database } from '../database.type';
import type { Transaction } from '../transaction.type';
import {
  attributeDefinitions,
  type AddressSnapshot,
  orderItems,
  orders,
  productVariants,
  products,
  reviews,
  users,
  variantAttributeValues,
} from '../schema';
import {
  demoReview,
  type DemoOrderPlan,
  planDemoOrders,
  productIndex,
  REVIEWS_PER_CUSTOMER,
} from './demo-plan';
import { DEMO_CUSTOMERS } from './seed-users';

/** A variant needs this much stock for the demo orders to reserve it, even when five customers buy it. */
const DEMO_MIN_STOCK = 6;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const RESERVATION_MINUTES = 30;
const CARRIER = 'Colissimo';

export interface DemoSeedResult {
  orders: number;
  reviews: number;
}

interface Candidate {
  productId: string;
  name: string;
  slug: string;
  variantId: string;
  sku: string;
  priceCents: number;
  label: string;
}

const demoAddress = (firstName: string, lastName: string): AddressSnapshot => ({
  firstName,
  lastName,
  line1: '12 rue de la Démonstration',
  line2: null,
  postalCode: '75011',
  city: 'Paris',
  country: 'FR',
  phone: '0102030405',
});

/** One in-stock variant for each product on sale, in a fixed order, with its "256 Go · Noir" label. */
async function loadCandidates(tx: Transaction): Promise<Candidate[]> {
  const rows = await tx
    .select({
      productId: products.id,
      name: products.name,
      slug: products.slug,
      variantId: productVariants.id,
      sku: productVariants.sku,
      priceCents: productVariants.priceCents,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        eq(products.status, 'ACTIVE'),
        eq(productVariants.isActive, true),
        gte(productVariants.stockAvailable, DEMO_MIN_STOCK),
      ),
    )
    .orderBy(asc(products.slug), asc(productVariants.position), asc(productVariants.id));
  // Rows come ordered by slug then position: the first row of a product is its default variant.
  const defaults = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!defaults.has(row.productId)) defaults.set(row.productId, row);
  const firstPerProduct = [...defaults.values()];

  const values = await tx
    .select({
      variantId: variantAttributeValues.variantId,
      valueNumber: variantAttributeValues.valueNumber,
      valueText: variantAttributeValues.valueText,
      valueBoolean: variantAttributeValues.valueBoolean,
      type: attributeDefinitions.type,
      unit: attributeDefinitions.unit,
      position: attributeDefinitions.position,
    })
    .from(variantAttributeValues)
    .innerJoin(
      attributeDefinitions,
      eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
    )
    .where(
      inArray(
        variantAttributeValues.variantId,
        firstPerProduct.map((row) => row.variantId),
      ),
    );
  const labels = variantLabels(values);
  return firstPerProduct.map((row) => ({ ...row, label: labels.get(row.variantId) ?? '' }));
}

/** The dates an order of this status went through, as Stripe's webhook and the admin would have left them. */
function orderDates(plan: DemoOrderPlan, now: number) {
  const createdAt = new Date(now - plan.daysAgo * DAY_MS);
  const expiresAt = new Date(createdAt.getTime() + RESERVATION_MINUTES * MINUTE_MS);
  if (plan.status === 'EXPIRED') return { createdAt, expiresAt, updatedAt: expiresAt };
  if (plan.status === 'CANCELLED') {
    const cancelledAt = new Date(createdAt.getTime() + 60 * MINUTE_MS);
    return { createdAt, expiresAt, cancelledAt, updatedAt: cancelledAt };
  }
  const paidAt = new Date(createdAt.getTime() + 10 * MINUTE_MS);
  if (plan.status === 'PAID') return { createdAt, expiresAt, paidAt, updatedAt: paidAt };
  const shippedAt = new Date(paidAt.getTime() + DAY_MS);
  if (plan.status === 'SHIPPED')
    return { createdAt, expiresAt, paidAt, shippedAt, updatedAt: shippedAt };
  const deliveredAt = new Date(shippedAt.getTime() + 3 * DAY_MS);
  return { createdAt, expiresAt, paidAt, shippedAt, deliveredAt, updatedAt: deliveredAt };
}

/**
 * Demo orders in every status and about forty reviews, for the demo customers (DEMO_PASSWORD).
 * Stock goes through InventoryService, so the ledger stays exact, and a cancelled or expired order
 * gives its units back. Payment is simply marked as done: there is no Stripe here. Running it again
 * adds nothing: orders are found again by their key, reviews by their (product, customer) pair.
 */
export async function seedDemoData(
  db: Database,
  env: Pick<Env, 'SHIPPING_FEE_CENTS' | 'FREE_SHIPPING_THRESHOLD_CENTS'>,
): Promise<DemoSeedResult> {
  const inventory = new InventoryService(db);
  return db.transaction(async (tx) => {
    const customers = await tx
      .select()
      .from(users)
      .where(
        inArray(
          users.email,
          DEMO_CUSTOMERS.map((customer) => customer.email),
        ),
      )
      .orderBy(asc(users.email));
    const candidates = await loadCandidates(tx);
    if (customers.length === 0 || candidates.length === 0) return { orders: 0, reviews: 0 };

    const now = Date.now();
    let createdOrders = 0;
    for (const plan of planDemoOrders(customers.length)) {
      const customer = customers[plan.customer];
      const lines = plan.slots.map(
        (slot) => candidates[productIndex(plan.customer, slot, candidates.length)],
      );
      const totals = computeTotals(
        lines.reduce((sum, line) => sum + line.priceCents, 0),
        {
          shippingFeeCents: env.SHIPPING_FEE_CENTS,
          freeShippingThresholdCents: env.FREE_SHIPPING_THRESHOLD_CENTS,
        },
      );
      const dates = orderDates(plan, now);
      const shipped = plan.status === 'SHIPPED' || plan.status === 'DELIVERED';
      const [order] = await tx
        .insert(orders)
        .values({
          number: nextOrderNumber,
          userId: customer.id,
          status: plan.status,
          subtotalCents: totals.subtotalCents,
          shippingCents: totals.shippingCents,
          totalCents: totals.totalCents,
          vatIncludedCents: totals.vatIncludedCents,
          email: customer.email,
          shippingAddress: demoAddress(customer.firstName, customer.lastName),
          idempotencyKey: plan.key,
          cancelReason: plan.status === 'CANCELLED' ? 'CUSTOMER_CANCELLED' : null,
          carrier: shipped ? CARRIER : null,
          trackingNumber: shipped
            ? `6A${String(100_000_000 + plan.customer * 1000 + plan.daysAgo)}`
            : null,
          ...dates,
        })
        .onConflictDoNothing({ target: [orders.userId, orders.idempotencyKey] })
        .returning({ id: orders.id });
      if (!order) continue;

      await tx.insert(orderItems).values(
        lines.map((line) => ({
          orderId: order.id,
          variantId: line.variantId,
          productId: line.productId,
          productName: line.name,
          productSlug: line.slug,
          variantLabel: line.label,
          sku: line.sku,
          unitPriceCents: line.priceCents,
          quantity: 1,
          lineTotalCents: line.priceCents,
        })),
      );
      // Every order reserves its stock like a checkout does; one that did not go through gives it back.
      await inventory.reserve(
        lines.map((line) => ({ variantId: line.variantId, quantity: 1 })),
        order.id,
        tx,
      );
      if (plan.status === 'CANCELLED' || plan.status === 'EXPIRED')
        await inventory.release(order.id, tx);
      createdOrders += 1;
    }

    const createdReviews = await seedReviews(tx, customers, now);
    return { orders: createdOrders, reviews: createdReviews };
  });
}

/** Each customer reviews the first eight products they paid for, oldest order first. */
async function seedReviews(
  tx: Transaction,
  customers: { id: string }[],
  now: number,
): Promise<number> {
  let created = 0;
  const touched = new Set<string>();
  for (const [position, customer] of customers.entries()) {
    const bought = await tx
      .select({ productId: orderItems.productId, paidAt: orders.paidAt })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          eq(orders.userId, customer.id),
          inArray(orders.status, ['PAID', 'SHIPPED', 'DELIVERED']),
        ),
      )
      .orderBy(asc(orders.createdAt), asc(orderItems.productSlug));
    const productIds = [...new Set(bought.map((item) => item.productId))].slice(
      0,
      REVIEWS_PER_CUSTOMER,
    );

    for (const [offset, productId] of productIds.entries()) {
      const review = demoReview(position * REVIEWS_PER_CUSTOMER + offset);
      const paidAt = bought.find((item) => item.productId === productId)?.paidAt ?? new Date(now);
      // A few days after the payment, a little later for each review, and never in the future.
      const writtenAt = new Date(
        Math.min(paidAt.getTime() + (3 + offset) * DAY_MS, now - 60 * MINUTE_MS),
      );
      const [inserted] = await tx
        .insert(reviews)
        .values({
          productId,
          userId: customer.id,
          rating: review.rating,
          title: review.title,
          body: review.body,
          status: review.hidden ? 'HIDDEN' : 'PUBLISHED',
          createdAt: writtenAt,
          updatedAt: writtenAt,
        })
        .onConflictDoNothing({ target: [reviews.productId, reviews.userId] })
        .returning({ id: reviews.id });
      if (inserted) {
        created += 1;
        touched.add(productId);
      }
    }
  }
  // The same code that keeps the aggregates exact when a customer writes a review.
  for (const productId of [...touched].sort()) {
    await lockProduct(tx, productId);
    await recomputeRating(tx, productId);
  }
  return created;
}
