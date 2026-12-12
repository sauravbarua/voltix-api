import { eq } from 'drizzle-orm';
import { AppError } from '../../src/common/errors/app-error';
import { productVariants, stockMovements } from '../../src/database/schema';
import { createOrder, createUser, createVariant } from '../factories';
import { type InventoryTestDb, startInventoryDb, stockMismatches } from '../helpers/inventory-db';

const TIMEOUT = 120_000;

describe('InventoryService', () => {
  let t: InventoryTestDb;

  beforeAll(async () => {
    t = await startInventoryDb();
  }, TIMEOUT);

  afterAll(async () => {
    await t?.stop();
  });

  afterEach(async () => {
    expect(await stockMismatches(t.pool)).toEqual([]);
  });

  const stockOf = async (variantId: string): Promise<number> => {
    const [row] = await t.db
      .select({ stock: productVariants.stockAvailable })
      .from(productVariants)
      .where(eq(productVariants.id, variantId));
    return row.stock;
  };

  const movementsOf = (variantId: string) =>
    t.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId))
      .orderBy(stockMovements.createdAt);

  const rejection = async (action: Promise<unknown>): Promise<AppError> => {
    const error = await action.then(
      () => null,
      (reason: unknown) => reason,
    );
    if (!(error instanceof AppError)) throw new Error(`Expected an AppError, got ${String(error)}`);
    return error;
  };

  describe('reserve', () => {
    it('takes the units and writes a negative RESERVE movement per variant', async () => {
      const [a, b] = [
        await createVariant(t.db, { stock: 5 }),
        await createVariant(t.db, { stock: 5 }),
      ];
      const order = await createOrder(t.db);

      await t.db.transaction((tx) =>
        t.inventory.reserve(
          [
            { variantId: a.id, quantity: 2 },
            { variantId: b.id, quantity: 1 },
          ],
          order.id,
          tx,
        ),
      );

      expect([await stockOf(a.id), await stockOf(b.id)]).toEqual([3, 4]);
      expect((await movementsOf(a.id)).at(-1)).toMatchObject({
        type: 'RESERVE',
        delta: -2,
        orderId: order.id,
      });
    });

    it('adds up a variant that appears on two lines', async () => {
      const variant = await createVariant(t.db, { stock: 5 });
      const order = await createOrder(t.db);

      await t.db.transaction((tx) =>
        t.inventory.reserve(
          [
            { variantId: variant.id, quantity: 1 },
            { variantId: variant.id, quantity: 2 },
          ],
          order.id,
          tx,
        ),
      );

      expect(await stockOf(variant.id)).toBe(2);
      expect(
        (await movementsOf(variant.id)).filter((movement) => movement.type === 'RESERVE'),
      ).toHaveLength(1);
    });

    it('is all or nothing: a failing line rolls back the lines before it', async () => {
      const enough = await createVariant(t.db, { stock: 5 });
      const scarce = await createVariant(t.db, { stock: 1 });
      const order = await createOrder(t.db);

      const error = await rejection(
        t.db.transaction((tx) =>
          t.inventory.reserve(
            [
              { variantId: enough.id, quantity: 2 },
              { variantId: scarce.id, quantity: 2 },
            ],
            order.id,
            tx,
          ),
        ),
      );

      expect(error).toMatchObject({ code: 'INSUFFICIENT_STOCK', statusCode: 409 });
      expect(error.details).toEqual({ variantId: scarce.id, available: 1 });
      expect(await stockOf(enough.id)).toBe(5);
      expect(await stockOf(scarce.id)).toBe(1);
      expect(
        (await movementsOf(enough.id)).filter((movement) => movement.orderId === order.id),
      ).toEqual([]);
    });

    it('refuses an inactive variant and reports nothing available', async () => {
      const variant = await createVariant(t.db, { stock: 5, isActive: false });
      const order = await createOrder(t.db);

      const error = await rejection(
        t.db.transaction((tx) =>
          t.inventory.reserve([{ variantId: variant.id, quantity: 1 }], order.id, tx),
        ),
      );

      expect(error.details).toEqual({ variantId: variant.id, available: 0 });
      expect(await stockOf(variant.id)).toBe(5);
    });
  });

  describe('release', () => {
    it('gives back what the order reserved, with positive RELEASE movements', async () => {
      const variant = await createVariant(t.db, { stock: 5 });
      const order = await createOrder(t.db);
      await t.db.transaction((tx) =>
        t.inventory.reserve([{ variantId: variant.id, quantity: 3 }], order.id, tx),
      );

      await t.db.transaction((tx) => t.inventory.release(order.id, tx));

      expect(await stockOf(variant.id)).toBe(5);
      expect((await movementsOf(variant.id)).at(-1)).toMatchObject({
        type: 'RELEASE',
        delta: 3,
        orderId: order.id,
      });
    });

    it('restores nothing when it is called again for the same order', async () => {
      const variant = await createVariant(t.db, { stock: 5 });
      const order = await createOrder(t.db);
      await t.db.transaction((tx) =>
        t.inventory.reserve([{ variantId: variant.id, quantity: 3 }], order.id, tx),
      );

      await t.db.transaction((tx) => t.inventory.release(order.id, tx));
      await t.db.transaction((tx) => t.inventory.release(order.id, tx));

      expect(await stockOf(variant.id)).toBe(5);
    });

    it('does nothing for an order that reserved nothing', async () => {
      const order = await createOrder(t.db);

      await t.db.transaction((tx) => t.inventory.release(order.id, tx));
    });
  });

  describe('receive and adjust', () => {
    it('receive adds stock and writes a RECEIPT movement', async () => {
      const variant = await createVariant(t.db, { stock: 2 });

      expect(await t.inventory.receive(variant.id, 5)).toBe(7);

      expect((await movementsOf(variant.id)).at(-1)).toMatchObject({ type: 'RECEIPT', delta: 5 });
    });

    it('adjust changes the stock with a reason and the acting user', async () => {
      const variant = await createVariant(t.db, { stock: 4 });
      const actor = await createUser(t.db);

      expect(await t.inventory.adjust(variant.id, -3, '  broken in storage ', actor.id)).toBe(1);

      expect((await movementsOf(variant.id)).at(-1)).toMatchObject({
        type: 'ADJUSTMENT',
        delta: -3,
        reason: 'broken in storage',
        actorUserId: actor.id,
      });
    });

    it('adjust refuses to make the stock negative and writes nothing', async () => {
      const variant = await createVariant(t.db, { stock: 2 });

      const error = await rejection(t.inventory.adjust(variant.id, -3, 'count'));

      expect(error).toMatchObject({ code: 'INSUFFICIENT_STOCK', statusCode: 409 });
      expect(error.details).toEqual({ variantId: variant.id, available: 2 });
      expect(await stockOf(variant.id)).toBe(2);
      expect(await movementsOf(variant.id)).toHaveLength(1);
    });

    it('rejects bad input and unknown variants', async () => {
      const variant = await createVariant(t.db, { stock: 2 });
      const unknown = '00000000-0000-4000-8000-000000000000';

      expect((await rejection(t.inventory.receive(variant.id, 0))).code).toBe('VALIDATION_ERROR');
      expect((await rejection(t.inventory.adjust(variant.id, 0, 'x'))).code).toBe(
        'VALIDATION_ERROR',
      );
      expect((await rejection(t.inventory.adjust(variant.id, 1, '   '))).code).toBe(
        'VALIDATION_ERROR',
      );
      expect((await rejection(t.inventory.receive(unknown, 1))).code).toBe('NOT_FOUND');
    });
  });
});
