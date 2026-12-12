import { styleText } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../../src/common/errors/app-error';
import { orders, productVariants, stockMovements } from '../../src/database/schema';
import type { StockLine } from '../../src/modules/inventory/stock-lines';
import { createOrder, createOrders, createVariant, type OrderRow } from '../factories';
import { type InventoryTestDb, startInventoryDb } from '../helpers/inventory-db';

const TIMEOUT = 5 * 60_000;
const PARALLEL = 20;

// Colours are forced on: Vitest runs tests in a worker, where stdout is not a terminal.
type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string): string =>
  styleText(style, text, { validateStream: false });
const title = (text: string) => console.log(`\n${paint(['bold', 'cyan'], text)}`);
const step = (text: string) => console.log(`   ${paint(['bold', 'yellow'], text)}`);
const note = (text: string) => console.log(`           ${paint('dim', text)}`);
const stock = (value: number) => paint(['bold', value === 0 ? 'red' : 'green'], String(value));

// Narrated version of the concurrency scenarios. Skipped unless `pnpm test:concurrency:demo` sets this.
describe.skipIf(process.env.CONCURRENCY_DEMO !== '1')('inventory concurrency, step by step', () => {
  let t: InventoryTestDb;
  let pendingOrders: OrderRow[];

  beforeAll(async () => {
    t = await startInventoryDb();
    pendingOrders = await createOrders(t.db, PARALLEL);
  }, TIMEOUT);

  afterAll(async () => {
    await t?.stop();
  });

  async function stockOf(variantId: string): Promise<number> {
    const [row] = await t.db
      .select({ stock: productVariants.stockAvailable })
      .from(productVariants)
      .where(eq(productVariants.id, variantId));
    return row.stock;
  }

  async function printLedger(variantId: string): Promise<void> {
    const rows = await t.db
      .select({ type: stockMovements.type, delta: stockMovements.delta })
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId))
      .orderBy(stockMovements.createdAt);
    const sum = rows.reduce((total, row) => total + row.delta, 0);
    const movements = rows
      .map((row) =>
        paint(
          row.delta > 0 ? 'green' : 'red',
          `${row.type} ${row.delta > 0 ? '+' : ''}${row.delta}`,
        ),
      )
      .join(', ');
    console.log(
      `   ${paint('dim', 'ledger:')} ${movements}  ${paint('dim', '=> sum')} ${stock(sum)}`,
    );
  }

  async function race(attempts: { orderId: string; lines: StockLine[] }[]): Promise<void> {
    const origin = performance.now();
    const elapsed = () => Math.round(performance.now() - origin);
    const outcomes = await Promise.all(
      attempts.map(async ({ orderId, lines }, index) => {
        const startedAt = elapsed();
        const won = await t.db
          .transaction((tx) => t.inventory.reserve(lines, orderId, tx))
          .then(
            () => paint(['bold', 'green'], 'WON the reservation'),
            (error: unknown) =>
              error instanceof AppError
                ? paint('red', `refused (${error.code})`)
                : paint(['bold', 'magenta'], `UNEXPECTED ERROR ${String(error)}`),
          );
        return { attempt: index + 1, startedAt, endedAt: elapsed(), won };
      }),
    );
    for (const o of outcomes.sort((a, b) => a.endedAt - b.endedAt)) {
      const times = `started +${String(o.startedAt).padStart(3)} ms  finished +${String(o.endedAt).padStart(4)} ms`;
      console.log(`   #${String(o.attempt).padStart(2, '0')}  ${paint('dim', times)}  ${o.won}`);
    }
  }

  it('1. twenty customers want the last unit', { timeout: TIMEOUT }, async () => {
    const variant = await createVariant(t.db, { stock: 1 });
    title('1. LAST UNIT');
    step(`Step 1: variant created with stock ${stock(await stockOf(variant.id))}`);
    await printLedger(variant.id);
    step(
      `Step 2: ${PARALLEL} reservations of 1 unit start at the same moment, each in its own transaction`,
    );
    note('listed in the order they finish:');

    await race(
      pendingOrders.map((order) => ({
        orderId: order.id,
        lines: [{ variantId: variant.id, quantity: 1 }],
      })),
    );

    step(`Step 3: stock is now ${stock(await stockOf(variant.id))} (never negative)`);
    await printLedger(variant.id);
  });

  it('2. opposite line orders on the same two variants', { timeout: TIMEOUT }, async () => {
    const scarce = await createVariant(t.db, { stock: 7 });
    const plenty = await createVariant(t.db, { stock: 100 });
    title('2. OPPOSITE LINE ORDERS');
    step('Step 1: the scarce variant has 7 units, the plentiful variant has 100 units');
    step('Step 2: 10 orders ask [scarce, plentiful] and 10 ask [plentiful, scarce], all at once');
    note('the service sorts the lines, so everyone locks the rows in the same order');

    await race(
      pendingOrders.map((order, index) => {
        const lines = [
          { variantId: scarce.id, quantity: 1 },
          { variantId: plenty.id, quantity: 1 },
        ];
        return { orderId: order.id, lines: index % 2 === 0 ? lines : lines.reverse() };
      }),
    );

    step(
      `Step 3: scarce stock ${stock(await stockOf(scarce.id))}, plentiful stock ${stock(await stockOf(plenty.id))}`,
    );
    note('plentiful = 100 - 7 = 93: the 13 refused orders reserved nothing there either');
  });

  it('3. expiry, cancel and webhook race on one order', { timeout: TIMEOUT }, async () => {
    const variant = await createVariant(t.db, { stock: 5 });
    const order = await createOrder(t.db);
    await t.db.transaction((tx) =>
      t.inventory.reserve([{ variantId: variant.id, quantity: 3 }], order.id, tx),
    );
    title('3. DOUBLE RELEASE');
    step(`Step 1: the order reserved 3 of 5 units, stock is ${stock(await stockOf(variant.id))}`);
    step('Step 2: six closers try to move the order out of PENDING_PAYMENT at once');

    const closers = [
      'expiry job',
      'customer cancel',
      'webhook',
      'expiry job',
      'customer cancel',
      'webhook',
    ];
    const outcomes = await Promise.all(
      closers.map((name, index) =>
        t.db.transaction(async (tx) => {
          const won = await tx
            .update(orders)
            .set({ status: index % 2 === 0 ? 'EXPIRED' : 'CANCELLED', cancelledAt: new Date() })
            .where(and(eq(orders.id, order.id), eq(orders.status, 'PENDING_PAYMENT')))
            .returning({ id: orders.id });
          if (won.length === 0)
            return paint('red', `${name}: lost the status change, releases nothing`);
          await t.inventory.release(order.id, tx);
          return paint(['bold', 'green'], `${name}: WON the status change, released the stock`);
        }),
      ),
    );
    for (const line of outcomes) console.log(`   - ${line}`);

    step(`Step 3: stock is ${stock(await stockOf(variant.id))} (5 = restored exactly once)`);
    await printLedger(variant.id);
  });
});
