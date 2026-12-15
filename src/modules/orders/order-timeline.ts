import type { orders } from '../../database/schema';

type OrderRow = typeof orders.$inferSelect;

/**
 * The dates the order went through, oldest first. The order of the statuses is the order of the
 * life of an order, so the list needs no sorting. An EXPIRED order is only ever touched by the
 * change that expired it, so its last update is its expiry time.
 */
export function buildTimeline(order: OrderRow): { status: string; at: string }[] {
  const steps: [string, Date | null][] = [
    ['PENDING_PAYMENT', order.createdAt],
    ['PAID', order.paidAt],
    ['SHIPPED', order.shippedAt],
    ['DELIVERED', order.deliveredAt],
    ['CANCELLED', order.cancelledAt],
    ['EXPIRED', order.status === 'EXPIRED' ? order.updatedAt : null],
  ];
  return steps.flatMap(([status, at]) => (at ? [{ status, at: at.toISOString() }] : []));
}
