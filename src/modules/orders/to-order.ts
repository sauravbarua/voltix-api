import type { orderItems, orders } from '../../database/schema';
import { toImageRef } from '../catalog/image-ref';
import { buildTimeline } from './order-timeline';
import type { Order, OrderItem } from './order.types';

type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;

/** A customer may review what they bought once the order is paid, and only once per product. */
const REVIEWABLE_STATUSES: OrderRow['status'][] = ['PAID', 'SHIPPED', 'DELIVERED'];

export function toOrder(
  row: OrderRow,
  items: ItemRow[],
  reviewedProductIds: ReadonlySet<string>,
): Order {
  const pending = row.status === 'PENDING_PAYMENT';
  const reviewable = REVIEWABLE_STATUSES.includes(row.status);
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    expiresAt: pending ? row.expiresAt.toISOString() : null,
    paidAt: row.paidAt?.toISOString() ?? null,
    items: items.map((item): OrderItem => ({
      id: item.id,
      productName: item.productName,
      productSlug: item.productSlug,
      variantLabel: item.variantLabel,
      sku: item.sku,
      image: toImageRef(item.imagePublicId, item.productName),
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
      lineTotalCents: item.lineTotalCents,
      canReview: reviewable && !reviewedProductIds.has(item.productId),
    })),
    subtotalCents: row.subtotalCents,
    shippingCents: row.shippingCents,
    vatIncludedCents: row.vatIncludedCents,
    totalCents: row.totalCents,
    shippingAddress: row.shippingAddress,
    timeline: buildTimeline(row),
    tracking:
      row.carrier || row.trackingNumber
        ? { carrier: row.carrier, trackingNumber: row.trackingNumber }
        : null,
    canCancel: pending,
  };
}
