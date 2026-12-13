import { eq } from 'drizzle-orm';
import type { AppError } from '../../src/common/errors/app-error';
import { cartItems, carts, productVariants } from '../../src/database/schema';
import { NO_CART_ID } from '../../src/modules/cart/cart.constants';
import { CartService } from '../../src/modules/cart/cart.service';
import { GuestCartCleanup } from '../../src/modules/cart/guest-cart-cleanup.service';
import { hashCartToken, newCartToken } from '../../src/modules/cart/cart-token';
import { CategoriesService } from '../../src/modules/categories/categories.service';
import { createUser, createVariant } from '../factories';
import { startInventoryDb, type InventoryTestDb } from '../helpers/inventory-db';
import { testConfig } from '../helpers/test-config';

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected a rejection');
};

describe('CartService on a real database', () => {
  let dbs: InventoryTestDb;
  let cart: CartService;
  let cleanup: GuestCartCleanup;
  const guest = { kind: 'guest', token: undefined } as const;
  const userOwner = (userId: string) => ({ kind: 'user', userId }) as const;

  const linesOf = async (userId: string) =>
    dbs.db
      .select({
        variantId: cartItems.variantId,
        quantity: cartItems.quantity,
        priceAtAddCents: cartItems.priceAtAddCents,
      })
      .from(cartItems)
      .innerJoin(carts, eq(carts.id, cartItems.cartId))
      .where(eq(carts.userId, userId));

  beforeAll(async () => {
    dbs = await startInventoryDb();
    cart = new CartService(dbs.db, new CategoriesService(dbs.db), testConfig());
    cleanup = new GuestCartCleanup(dbs.db);
  });
  afterAll(async () => {
    await dbs?.stop();
  });

  it('keeps every unit of 8 parallel adds to the same line, on a cart that does not exist yet', async () => {
    const user = await createUser(dbs.db);
    const variant = await createVariant(dbs.db, { stock: 100 });

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 }),
      ),
    );

    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(0);
    expect(await linesOf(user.id)).toEqual([
      { variantId: variant.id, quantity: 8, priceAtAddCents: 1000 },
    ]);
    expect(await dbs.db.select().from(carts).where(eq(carts.userId, user.id))).toHaveLength(1);
  });

  it('never lets a line pass 10 units, however many adds arrive', async () => {
    const user = await createUser(dbs.db);
    const variant = await createVariant(dbs.db, { stock: 100 });

    await Promise.all(
      Array.from({ length: 20 }, () =>
        cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 }),
      ),
    );

    expect((await linesOf(user.id))[0].quantity).toBe(10);
  });

  it('lets exactly as many parallel adds win as there are units in stock, and rolls the others back', async () => {
    const user = await createUser(dbs.db);
    const variant = await createVariant(dbs.db, { stock: 3 });

    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 }),
      ),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(failures.map((failure) => (failure.reason as AppError).code)).toEqual(
      Array(3).fill('INSUFFICIENT_STOCK'),
    );
    expect((await linesOf(user.id))[0].quantity).toBe(3);
  });

  it('reports the stock that is left when an add is refused', async () => {
    const variant = await createVariant(dbs.db, { stock: 2 });

    const error = await rejection(cart.add(guest, { variantId: variant.id, quantity: 3 }));

    expect(error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      statusCode: 409,
      details: { variantId: variant.id, available: 2 },
    });
  });

  it('does not create a cart for an add that is refused', async () => {
    const user = await createUser(dbs.db);
    const variant = await createVariant(dbs.db, { stock: 0 });

    await rejection(cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 }));

    expect(await dbs.db.select().from(carts).where(eq(carts.userId, user.id))).toHaveLength(0);
  });

  it('treats an expired guest cart as if it did not exist, and starts a new one with a new token', async () => {
    const variant = await createVariant(dbs.db, { stock: 10 });
    const first = await cart.add(guest, { variantId: variant.id, quantity: 2 });
    const token = first.guestToken ?? '';
    await dbs.db
      .update(carts)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(carts.guestTokenHash, hashCartToken(token)));

    const seen = await cart.get({ kind: 'guest', token });
    const second = await cart.add({ kind: 'guest', token }, { variantId: variant.id, quantity: 1 });

    expect(seen).toMatchObject({ id: NO_CART_ID, lines: [] });
    expect(second.guestToken).not.toBeNull();
    expect(second.guestToken).not.toBe(token);
    expect(second.cart.lines[0].quantity).toBe(1);
  });

  describe('merge at login', () => {
    it('adds the guest lines to the user cart, capped at 10, keeps the user price notice, and deletes the guest cart', async () => {
      const user = await createUser(dbs.db);
      const shared = await createVariant(dbs.db, { stock: 100, priceCents: 1000 });
      const onlyUser = await createVariant(dbs.db, { stock: 100 });
      const onlyGuest = await createVariant(dbs.db, { stock: 100, priceCents: 700 });
      await cart.add(userOwner(user.id), { variantId: shared.id, quantity: 4 });
      await cart.add(userOwner(user.id), { variantId: onlyUser.id, quantity: 1 });
      const { guestToken } = await cart.add(guest, { variantId: shared.id, quantity: 9 });
      await cart.add(
        { kind: 'guest', token: guestToken ?? '' },
        { variantId: onlyGuest.id, quantity: 2 },
      );
      // The price moves after the user added the shared variant: the user's own notice must survive.
      await dbs.db
        .update(productVariants)
        .set({ priceCents: 1100 })
        .where(eq(productVariants.id, shared.id));

      await cart.mergeGuestCart(user.id, guestToken ?? '');

      const lines = new Map((await linesOf(user.id)).map((line) => [line.variantId, line]));
      expect(lines.get(shared.id)).toMatchObject({ quantity: 10, priceAtAddCents: 1000 });
      expect(lines.get(onlyUser.id)).toMatchObject({ quantity: 1 });
      expect(lines.get(onlyGuest.id)).toMatchObject({ quantity: 2, priceAtAddCents: 700 });
      expect(lines.size).toBe(3);
      expect(
        await dbs.db
          .select()
          .from(carts)
          .where(eq(carts.guestTokenHash, hashCartToken(guestToken ?? ''))),
      ).toHaveLength(0);
    });

    it('creates the user cart when the user has none', async () => {
      const user = await createUser(dbs.db);
      const variant = await createVariant(dbs.db, { stock: 10 });
      const { guestToken } = await cart.add(guest, { variantId: variant.id, quantity: 2 });

      await cart.mergeGuestCart(user.id, guestToken ?? '');

      expect(await linesOf(user.id)).toMatchObject([{ variantId: variant.id, quantity: 2 }]);
    });

    it('copies the guest lines once when several logins with the same cookie race', async () => {
      const user = await createUser(dbs.db);
      const variant = await createVariant(dbs.db, { stock: 100 });
      const { guestToken } = await cart.add(guest, { variantId: variant.id, quantity: 2 });

      await Promise.all(
        Array.from({ length: 6 }, () => cart.mergeGuestCart(user.id, guestToken ?? '')),
      );

      expect(await linesOf(user.id)).toMatchObject([{ variantId: variant.id, quantity: 2 }]);
    });

    it('ignores a missing, unknown or expired cookie', async () => {
      const user = await createUser(dbs.db);
      const variant = await createVariant(dbs.db, { stock: 10 });
      const { guestToken } = await cart.add(guest, { variantId: variant.id, quantity: 1 });
      await dbs.db
        .update(carts)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(carts.guestTokenHash, hashCartToken(guestToken ?? '')));

      await cart.mergeGuestCart(user.id, undefined);
      await cart.mergeGuestCart(user.id, newCartToken());
      await cart.mergeGuestCart(user.id, guestToken ?? '');

      expect(await linesOf(user.id)).toHaveLength(0);
    });
  });

  describe('expired guest cart cleanup', () => {
    it('deletes expired guest carts with their lines, and nothing else', async () => {
      const variant = await createVariant(dbs.db, { stock: 10 });
      const user = await createUser(dbs.db);
      await cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 });
      const live = await cart.add(guest, { variantId: variant.id, quantity: 1 });
      const stale = await cart.add(guest, { variantId: variant.id, quantity: 1 });
      const staleHash = hashCartToken(stale.guestToken ?? '');
      await dbs.db
        .update(carts)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(carts.guestTokenHash, staleHash));
      const [staleRow] = await dbs.db
        .select()
        .from(carts)
        .where(eq(carts.guestTokenHash, staleHash));

      const deleted = await cleanup.deleteExpired();

      expect(deleted).toBeGreaterThanOrEqual(1);
      expect(await dbs.db.select().from(carts).where(eq(carts.id, staleRow.id))).toHaveLength(0);
      expect(
        await dbs.db.select().from(cartItems).where(eq(cartItems.cartId, staleRow.id)),
      ).toHaveLength(0);
      expect((await cart.get({ kind: 'guest', token: live.guestToken ?? '' })).lines).toHaveLength(
        1,
      );
      expect((await cart.get(userOwner(user.id))).lines).toHaveLength(1);
      expect(await cleanup.deleteExpired()).toBe(0);
    });

    it('never deletes a user cart, which has no expiry', async () => {
      const user = await createUser(dbs.db);
      const variant = await createVariant(dbs.db, { stock: 10 });
      await cart.add(userOwner(user.id), { variantId: variant.id, quantity: 1 });

      await cleanup.deleteExpired();

      expect(await dbs.db.select().from(carts).where(eq(carts.userId, user.id))).toHaveLength(1);
    });
  });
});
