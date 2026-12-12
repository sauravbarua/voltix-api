import type { Database } from '../../src/database/database.type';
import { orders } from '../../src/database/schema';
import { unique } from './unique';
import { createUser } from './user.factory';

export type OrderRow = typeof orders.$inferSelect;

export interface OrderOptions {
  /** By default each order gets its own user: a user can have only one pending order. */
  userId?: string;
  status?: OrderRow['status'];
}

const RESERVATION_MS = 30 * 60 * 1000;

export async function createOrder(db: Database, options: OrderOptions = {}): Promise<OrderRow> {
  const userId = options.userId ?? (await createUser(db)).id;
  const [order] = await db
    .insert(orders)
    .values({
      number: unique('TEST'),
      userId,
      status: options.status ?? 'PENDING_PAYMENT',
      subtotalCents: 1000,
      shippingCents: 0,
      totalCents: 1000,
      vatIncludedCents: 167,
      email: 'customer@example.test',
      shippingAddress: {
        firstName: 'Test',
        lastName: 'Customer',
        line1: '1 rue de Test',
        line2: null,
        postalCode: '75001',
        city: 'Paris',
        country: 'FR',
        phone: '0102030405',
      },
      idempotencyKey: unique('key'),
      expiresAt: new Date(Date.now() + RESERVATION_MS),
    })
    .returning();
  return order;
}

export function createOrders(db: Database, count: number): Promise<OrderRow[]> {
  return Promise.all(Array.from({ length: count }, () => createOrder(db)));
}
