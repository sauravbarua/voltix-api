import { and, eq } from 'drizzle-orm';
import { AppError } from '../../src/common/errors/app-error';
import { orders, productVariants, stockMovements } from '../../src/database/schema';
import type { StockLine } from '../../src/modules/inventory/stock-lines';
import { createOrder, createOrders, createVariant, type OrderRow } from '../factories';
import { type InventoryTestDb, startInventoryDb, stockMismatches } from '../helpers/inventory-db';

const PARALLEL = 20;
// One run by default; `pnpm test:concurrency:repeat` sets it to 50.
const REPEATS = Number(process.env.CONCURRENCY_REPEATS ?? 1);
const TIMEOUT = 5 * 60_000;

interface Attempt {
  orderId: string;
  lines: StockLine[];
}

describe('inventory under concurrency', () => {
  let t: InventoryTestDb;
  let pendingOrders: OrderRow[];

  beforeAll(async () => {
    t = await startInventoryDb();
    // One order per parallel caller: the movements point at real orders.
    pendingOrders = await createOrders(t.db, PARALLEL);
  }, TIMEOUT);

  afterAll(async () => {
    await t?.stop();
  });

  // The ledger invariant holds after every test, for every variant in the database.
  afterEach(async () => {
    expect(await stockMismatches(t.pool)).toEqual([]);
  });

  const reserveInParallel = (attempts: Attempt[]) =>
    Promise.allSettled(
      attempts.map(({ orderId, lines }) =>
        t.db.transaction((tx) => t.inventory.reserve(lines, orderId, tx)),
      ),
    );

  const failureCodes = (results: PromiseSettledResult<unknown>[]): string[] =>
    results.flatMap((result) =>
      result.status === 'rejected'
        ? [result.reason instanceof AppError ? result.reason.code : String(result.reason)]
        : [],
    );

  const wins = (results: PromiseSettledResult<unknown>[]): number =>
    results.filter((result) => result.status === 'fulfilled').length;

  async function stockOf(variantId: string): Promise<number> {
    const [row] = await t.db
      .select({ stock: productVariants.stockAvailable })
      .from(productVariants)
      .where(eq(productVariants.id, variantId));
    return row.stock;
  }

  async function reservedOf(variantId: string): Promise<number> {
    const rows = await t.db
      .select({ delta: stockMovements.delta })
      .from(stockMovements)
      .where(and(eq(stockMovements.variantId, variantId), eq(stockMovements.type, 'RESERVE')));
    return -rows.reduce((sum, row) => sum + row.delta, 0);
  }

  it(
    'lets exactly one of 20 parallel reservations take the last unit',
    { timeout: TIMEOUT },
    async () => {
      for (let run = 0; run < REPEATS; run++) {
        const variant = await createVariant(t.db, { stock: 1 });

        const results = await reserveInParallel(
          pendingOrders.map((order) => ({
            orderId: order.id,
            lines: [{ variantId: variant.id, quantity: 1 }],
          })),
        );

        expect(wins(results)).toBe(1);
        expect(failureCodes(results)).toEqual(
          Array<string>(PARALLEL - 1).fill('INSUFFICIENT_STOCK'),
        );
        expect(await stockOf(variant.id)).toBe(0);
        expect(await reservedOf(variant.id)).toBe(1);
      }
    },
  );

  it(
    'reserves several units at once without ever going below zero',
    { timeout: TIMEOUT },
    async () => {
      for (let run = 0; run < REPEATS; run++) {
        const variant = await createVariant(t.db, { stock: 7 });

        const results = await reserveInParallel(
          pendingOrders.map((order) => ({
            orderId: order.id,
            lines: [{ variantId: variant.id, quantity: 2 }],
          })),
        );

        // 7 units, 2 per order: three orders fit, one unit is left over.
        expect(wins(results)).toBe(3);
        expect(await stockOf(variant.id)).toBe(1);
        expect(await reservedOf(variant.id)).toBe(6);
      }
    },
  );

  it(
    'reserves multi-line orders with the same variants in opposite orders: no deadlock, no partial reservation',
    { timeout: TIMEOUT },
    async () => {
      for (let run = 0; run < REPEATS; run++) {
        const scarce = await createVariant(t.db, { stock: 7 });
        const plenty = await createVariant(t.db, { stock: 100 });
        const lines = (reversed: boolean): StockLine[] => {
          const both = [
            { variantId: scarce.id, quantity: 1 },
            { variantId: plenty.id, quantity: 1 },
          ];
          return reversed ? both.reverse() : both;
        };

        const results = await reserveInParallel(
          pendingOrders.map((order, index) => ({
            orderId: order.id,
            lines: lines(index % 2 === 1),
          })),
        );

        // A deadlock would show up as a Postgres error instead of INSUFFICIENT_STOCK.
        expect(wins(results)).toBe(7);
        expect(failureCodes(results)).toEqual(
          Array<string>(PARALLEL - 7).fill('INSUFFICIENT_STOCK'),
        );
        expect(await stockOf(scarce.id)).toBe(0);
        // The failed orders reserved nothing on the plentiful variant either.
        expect(await stockOf(plenty.id)).toBe(93);
        expect(await reservedOf(plenty.id)).toBe(7);
      }
    },
  );

  // Stands in for the order service of Phase 11: the status change is the guard, and
  // release() runs in the same transaction only for the caller that wins it.
  const closeOrder = (orderId: string, status: 'EXPIRED' | 'CANCELLED'): Promise<boolean> =>
    t.db.transaction(async (tx) => {
      const won = await tx
        .update(orders)
        .set({ status, cancelledAt: new Date() })
        .where(and(eq(orders.id, orderId), eq(orders.status, 'PENDING_PAYMENT')))
        .returning({ id: orders.id });
      if (won.length === 0) return false;
      await t.inventory.release(orderId, tx);
      return true;
    });

  it(
    'restores the stock exactly once when expiry, cancel and webhook race on one order',
    { timeout: TIMEOUT },
    async () => {
      for (let run = 0; run < REPEATS; run++) {
        const variant = await createVariant(t.db, { stock: 5 });
        const order = await createOrder(t.db);
        await t.db.transaction((tx) =>
          t.inventory.reserve([{ variantId: variant.id, quantity: 3 }], order.id, tx),
        );
        expect(await stockOf(variant.id)).toBe(2);

        const outcomes = await Promise.all([
          closeOrder(order.id, 'EXPIRED'),
          closeOrder(order.id, 'CANCELLED'),
          closeOrder(order.id, 'EXPIRED'),
          closeOrder(order.id, 'CANCELLED'),
          closeOrder(order.id, 'EXPIRED'),
          closeOrder(order.id, 'CANCELLED'),
        ]);

        expect(outcomes.filter(Boolean)).toHaveLength(1);
        expect(await stockOf(variant.id)).toBe(5);
      }
    },
  );

  it(
    'keeps the ledger equal to the stock under a mix of reservations, receipts and adjustments',
    { timeout: TIMEOUT },
    async () => {
      const variants = await Promise.all([3, 4, 5].map((stock) => createVariant(t.db, { stock })));
      const operations = Array.from({ length: 40 }, (_, index) => {
        const variant = variants[index % variants.length];
        const other = variants[(index + 1) % variants.length];
        const order = pendingOrders[index % PARALLEL];
        switch (index % 4) {
          case 0:
            return t.db.transaction((tx) =>
              t.inventory.reserve([{ variantId: variant.id, quantity: 1 }], order.id, tx),
            );
          case 1:
            return t.inventory.receive(variant.id, 2);
          case 2:
            return t.inventory.adjust(variant.id, -1, 'count correction');
          default:
            return t.db.transaction((tx) =>
              t.inventory.reserve(
                [
                  { variantId: variant.id, quantity: 1 },
                  { variantId: other.id, quantity: 1 },
                ],
                order.id,
                tx,
              ),
            );
        }
      });

      const results = await Promise.allSettled(operations);

      // Refusals are fine; anything else (a deadlock, a CHECK violation) is not.
      expect(failureCodes(results).filter((code) => code !== 'INSUFFICIENT_STOCK')).toEqual([]);
      for (const variant of variants) expect(await stockOf(variant.id)).toBeGreaterThanOrEqual(0);
    },
  );
});
