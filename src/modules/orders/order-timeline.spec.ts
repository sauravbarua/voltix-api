import type { orders } from '../../database/schema';
import { buildTimeline } from './order-timeline';

type OrderRow = typeof orders.$inferSelect;

const at = (hour: number) => new Date(`2026-12-15T${String(hour).padStart(2, '0')}:00:00Z`);

const row = (overrides: Partial<OrderRow>): OrderRow =>
  ({
    status: 'PENDING_PAYMENT',
    createdAt: at(8),
    updatedAt: at(8),
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    ...overrides,
  }) as OrderRow;

describe('buildTimeline', () => {
  it('has one entry for a new order', () => {
    expect(buildTimeline(row({}))).toEqual([
      { status: 'PENDING_PAYMENT', at: '2026-12-15T08:00:00.000Z' },
    ]);
  });

  it('lists the steps of a delivered order in order', () => {
    const timeline = buildTimeline(
      row({ status: 'DELIVERED', paidAt: at(9), shippedAt: at(10), deliveredAt: at(11) }),
    );

    expect(timeline.map((step) => step.status)).toEqual([
      'PENDING_PAYMENT',
      'PAID',
      'SHIPPED',
      'DELIVERED',
    ]);
  });

  it('ends a cancelled order with the cancellation', () => {
    const timeline = buildTimeline(row({ status: 'CANCELLED', cancelledAt: at(9) }));

    expect(timeline.map((step) => step.status)).toEqual(['PENDING_PAYMENT', 'CANCELLED']);
  });

  it('ends an expired order with the time it expired', () => {
    const timeline = buildTimeline(row({ status: 'EXPIRED', updatedAt: at(9) }));

    expect(timeline).toEqual([
      { status: 'PENDING_PAYMENT', at: '2026-12-15T08:00:00.000Z' },
      { status: 'EXPIRED', at: '2026-12-15T09:00:00.000Z' },
    ]);
  });
});
