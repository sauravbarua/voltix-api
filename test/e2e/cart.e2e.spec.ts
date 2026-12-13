import { eq } from 'drizzle-orm';
import request from 'supertest';
import { carts, categories, productVariants, products } from '../../src/database/schema';
import { hashCartToken } from '../../src/modules/cart/cart-token';
import { NO_CART_ID } from '../../src/modules/cart/cart.constants';
import type { Cart } from '../../src/modules/cart/cart.types';
import { createUser, createVariant } from '../factories';
import { authHeaders } from '../helpers/auth';
import { cookieNamed } from '../helpers/cookies';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
type ErrorBody = { code: string; details?: { variantId: string; available: number } };

// The whole app shares one throttle budget of 100 requests a minute: this file stays well under it.
describe('cart', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());

  /** A guest as the browser is: it sends the cart_token cookie back, with the web Origin. */
  const guestCall = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token?: string) => {
    const call = http()[method](`/api/v1${path}`);
    return token ? call.set('Cookie', `cart_token=${token}`).set('Origin', ORIGIN) : call;
  };
  const addAsGuest = (variantId: string, quantity?: number, token?: string) =>
    guestCall('post', '/cart/items', token).send({ variantId, quantity });
  const tokenOf = (response: { headers: Record<string, unknown> }) =>
    cookieNamed(response.headers['set-cookie'] as string[], 'cart_token');
  const cartOf = (response: { body: unknown }) => response.body as Cart;
  const cartRows = async (token: string) =>
    testApp.db
      .select()
      .from(carts)
      .where(eq(carts.guestTokenHash, hashCartToken(token)));

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('a guest', () => {
    it('sees an empty cart before adding anything, and nothing is stored or set', async () => {
      const before = await testApp.db.select().from(carts);
      const response = await http().get('/api/v1/cart').expect(200);

      expect(cartOf(response)).toEqual({
        id: NO_CART_ID,
        lines: [],
        itemCount: 0,
        totals: {
          subtotalCents: 0,
          shippingCents: 0,
          vatIncludedCents: 0,
          totalCents: 0,
          freeShippingRemainingCents: 5000,
        },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await testApp.db.select().from(carts)).toHaveLength(before.length);
    });

    it('gets the cart_token cookie on the first add, and only its hash is stored', async () => {
      const variant = await createVariant(testApp.db, { stock: 20, priceCents: 1000 });
      const response = await addAsGuest(variant.id, 2).expect(201);
      const cookie = tokenOf(response);

      expect(cookie.value).toMatch(/^[\w-]{43}$/);
      expect(cookie.attributes).toMatchObject({ httponly: true, samesite: 'Lax', path: '/' });
      expect(cookie.attributes.secure).toBeUndefined();
      expect(Number(cookie.attributes['max-age'])).toBe(30 * 86_400);
      const [row] = await cartRows(cookie.value);
      expect(row.guestTokenHash).toBe(hashCartToken(cookie.value));
      expect(row.guestTokenHash).not.toBe(cookie.value);
      expect(row.userId).toBeNull();

      const cart = cartOf(response);
      expect(cart.id).toBe(row.id);
      expect(cart.lines[0]).toMatchObject({
        variantId: variant.id,
        unitPriceCents: 1000,
        quantity: 2,
        lineTotalCents: 2000,
        priceChanged: false,
        issue: null,
        availability: 'IN_STOCK',
      });
      expect(cart.totals).toEqual({
        subtotalCents: 2000,
        shippingCents: 490,
        vatIncludedCents: 415,
        totalCents: 2490,
        freeShippingRemainingCents: 3000,
      });
    });

    it('reads the same cart back with the cookie, and slides its expiry on every change', async () => {
      const variant = await createVariant(testApp.db, { stock: 20 });
      const first = await addAsGuest(variant.id).expect(201);
      const token = tokenOf(first).value;
      await testApp.db
        .update(carts)
        .set({ expiresAt: new Date(Date.now() + 60_000) })
        .where(eq(carts.guestTokenHash, hashCartToken(token)));

      const read = await guestCall('get', '/cart', token).expect(200);
      const changed = await addAsGuest(variant.id, 1, token).expect(201);

      expect(cartOf(read).id).toBe(cartOf(first).id);
      expect(cartOf(changed).lines[0].quantity).toBe(2);
      expect(tokenOf(changed).value).toBe(token); // same cart, the cookie is only renewed
      const [row] = await cartRows(token);
      expect(row.expiresAt?.getTime() ?? 0).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    });

    it('sums adds of the same variant and caps a line at 10', async () => {
      const variant = await createVariant(testApp.db, { stock: 50 });
      const token = tokenOf(await addAsGuest(variant.id, 7).expect(201)).value;

      const second = await addAsGuest(variant.id, 6, token).expect(201);

      expect(cartOf(second).lines).toHaveLength(1);
      expect(cartOf(second).lines[0].quantity).toBe(10);
    });

    it('refuses a change that carries the cookie without the web Origin', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const token = tokenOf(await addAsGuest(variant.id).expect(201)).value;

      await http()
        .post('/api/v1/cart/items')
        .set('Cookie', `cart_token=${token}`)
        .send({ variantId: variant.id })
        .expect(403);
      await http()
        .post('/api/v1/cart/items')
        .set('Cookie', `cart_token=${token}`)
        .set('Origin', 'https://evil.example')
        .send({ variantId: variant.id })
        .expect(403);
      expect(cartOf(await guestCall('get', '/cart', token).expect(200)).lines[0].quantity).toBe(1);
    });

    it('answers 409 INSUFFICIENT_STOCK with what is left, and changes nothing', async () => {
      const variant = await createVariant(testApp.db, { stock: 3 });
      const token = tokenOf(await addAsGuest(variant.id, 2).expect(201)).value;

      const add = await addAsGuest(variant.id, 2, token).expect(409);
      expect(add.body as ErrorBody).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { variantId: variant.id, available: 3 },
      });
      const line = cartOf(await guestCall('get', '/cart', token).expect(200)).lines[0];
      expect(line.quantity).toBe(2);

      const patch = await guestCall('patch', `/cart/items/${line.id}`, token)
        .send({ quantity: 4 })
        .expect(409);
      expect(patch.body as ErrorBody).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { available: 3 },
      });
    });

    it('refuses an unknown variant, a bad id and a bad quantity', async () => {
      const variant = await createVariant(testApp.db);

      await addAsGuest('2f6d2c0e-4c1c-4d5e-8f55-7d2f4f2c1a11').expect(404);
      await addAsGuest('not-a-uuid').expect(400);
      await addAsGuest(variant.id, 0).expect(400);
      await addAsGuest(variant.id, 11).expect(400);
      await http().post('/api/v1/cart/items').send({}).expect(400);
    });

    it('refuses an inactive variant, a product that is not ACTIVE and a hidden category', async () => {
      const inactive = await createVariant(testApp.db, { isActive: false });
      const draft = await createVariant(testApp.db);
      await testApp.db
        .update(products)
        .set({ status: 'DRAFT' })
        .where(eq(products.id, draft.productId));
      const hidden = await createVariant(testApp.db);
      const [product] = await testApp.db
        .select()
        .from(products)
        .where(eq(products.id, hidden.productId));
      await testApp.db
        .update(categories)
        .set({ isActive: false })
        .where(eq(categories.id, product.categoryId));

      for (const variant of [inactive, draft, hidden]) {
        const response = await addAsGuest(variant.id).expect(409);
        expect(response.body as ErrorBody).toMatchObject({ code: 'VARIANT_UNAVAILABLE' });
        expect(response.headers['set-cookie']).toBeUndefined(); // a refused add leaves no cart behind
      }
    });

    it('updates and removes lines, and answers 404 for a line that is not in this cart', async () => {
      const a = await createVariant(testApp.db, { stock: 20 });
      const b = await createVariant(testApp.db, { stock: 20 });
      const token = tokenOf(await addAsGuest(a.id, 2).expect(201)).value;
      const two = cartOf(await addAsGuest(b.id, 1, token).expect(201));
      const [lineA, lineB] = two.lines;
      const stranger = tokenOf(await addAsGuest(a.id).expect(201)).value;

      const patched = await guestCall('patch', `/cart/items/${lineA.id}`, token)
        .send({ quantity: 5 })
        .expect(200);
      expect(cartOf(patched).lines.map((line) => line.quantity)).toEqual([5, 1]);

      // Another cart cannot touch these lines, and they answer exactly like a missing line.
      await guestCall('patch', `/cart/items/${lineA.id}`, stranger)
        .send({ quantity: 1 })
        .expect(404);
      await guestCall('delete', `/cart/items/${lineA.id}`, stranger).expect(404);
      await guestCall('delete', `/cart/items/2f6d2c0e-4c1c-4d5e-8f55-7d2f4f2c1a11`, token).expect(
        404,
      );
      await guestCall('patch', `/cart/items/${lineA.id}`, token).send({ quantity: 0 }).expect(400);
      await guestCall('delete', '/cart/items/not-a-uuid', token).expect(400);

      const removed = await guestCall('delete', `/cart/items/${lineA.id}`, token).expect(200);
      expect(cartOf(removed).lines.map((line) => line.id)).toEqual([lineB.id]);
      await guestCall('delete', `/cart/items/${lineB.id}`, token).expect(200);
      expect(cartOf(await guestCall('get', '/cart', token).expect(200)).lines).toEqual([]);
    });

    it('does not create a cart for a PATCH or DELETE without a cookie', async () => {
      const before = (await testApp.db.select().from(carts)).length;

      const patch = await http()
        .patch('/api/v1/cart/items/2f6d2c0e-4c1c-4d5e-8f55-7d2f4f2c1a11')
        .send({ quantity: 1 })
        .expect(404);
      await http().delete('/api/v1/cart/items/2f6d2c0e-4c1c-4d5e-8f55-7d2f4f2c1a11').expect(404);

      expect(patch.headers['set-cookie']).toBeUndefined();
      expect(await testApp.db.select().from(carts)).toHaveLength(before);
    });

    it('treats a garbage or expired cookie as no cart, and a new add starts a new cart', async () => {
      const variant = await createVariant(testApp.db, { stock: 10 });
      const old = tokenOf(await addAsGuest(variant.id).expect(201)).value;
      await testApp.db
        .update(carts)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(carts.guestTokenHash, hashCartToken(old)));

      expect(cartOf(await guestCall('get', '/cart', 'garbage').expect(200)).id).toBe(NO_CART_ID);
      expect(cartOf(await guestCall('get', '/cart', old).expect(200)).id).toBe(NO_CART_ID);
      const fresh = await addAsGuest(variant.id, 1, old).expect(201);
      expect(tokenOf(fresh).value).not.toBe(old);
      expect(cartOf(fresh).lines[0].quantity).toBe(1);
    });
  });

  describe('lines that changed after they were added', () => {
    it('bills the current price and says the price changed', async () => {
      const variant = await createVariant(testApp.db, { stock: 10, priceCents: 1000 });
      const token = tokenOf(await addAsGuest(variant.id, 2).expect(201)).value;
      await testApp.db
        .update(productVariants)
        .set({ priceCents: 1300 })
        .where(eq(productVariants.id, variant.id));

      const [line] = cartOf(await guestCall('get', '/cart', token).expect(200)).lines;

      expect(line).toMatchObject({
        unitPriceCents: 1300,
        lineTotalCents: 2600,
        priceChanged: true,
      });
    });

    it('reports a quantity above the stock, still lets it be reduced, and allows nothing above the stock', async () => {
      const variant = await createVariant(testApp.db, { stock: 10 });
      const token = tokenOf(await addAsGuest(variant.id, 5).expect(201)).value;
      await testApp.db
        .update(productVariants)
        .set({ stockAvailable: 2 })
        .where(eq(productVariants.id, variant.id));

      const read = cartOf(await guestCall('get', '/cart', token).expect(200)).lines[0];
      expect(read).toMatchObject({
        issue: 'QUANTITY_EXCEEDS_STOCK',
        availability: 'LOW_STOCK',
        availableQuantity: 2,
      });

      await guestCall('patch', `/cart/items/${read.id}`, token).send({ quantity: 3 }).expect(409);
      const reduced = await guestCall('patch', `/cart/items/${read.id}`, token)
        .send({ quantity: 2 })
        .expect(200);
      expect(cartOf(reduced).lines[0]).toMatchObject({ issue: null, quantity: 2 });
    });

    it('reports an unavailable line, leaves it out of the totals, and still lets it be removed', async () => {
      const gone = await createVariant(testApp.db, { stock: 10, priceCents: 4000 });
      const kept = await createVariant(testApp.db, { stock: 10, priceCents: 1000 });
      const token = tokenOf(await addAsGuest(gone.id, 1).expect(201)).value;
      await addAsGuest(kept.id, 1, token).expect(201);
      await testApp.db
        .update(productVariants)
        .set({ isActive: false })
        .where(eq(productVariants.id, gone.id));

      const cart = cartOf(await guestCall('get', '/cart', token).expect(200));
      const unavailable = cart.lines.find((line) => line.variantId === gone.id);

      expect(unavailable).toMatchObject({
        issue: 'UNAVAILABLE',
        availability: 'OUT_OF_STOCK',
        availableQuantity: null,
      });
      expect(cart.itemCount).toBe(2);
      expect(cart.totals.subtotalCents).toBe(1000);
      await guestCall('patch', `/cart/items/${unavailable?.id}`, token)
        .send({ quantity: 2 })
        .expect(409);
      expect(
        cartOf(await guestCall('delete', `/cart/items/${unavailable?.id}`, token).expect(200))
          .lines,
      ).toHaveLength(1);
    });

    it('ships for free from 50 €, and shows the VAT of the whole total', async () => {
      const variant = await createVariant(testApp.db, { stock: 10, priceCents: 2500 });
      const token = tokenOf(await addAsGuest(variant.id, 2).expect(201)).value;

      expect(cartOf(await guestCall('get', '/cart', token).expect(200)).totals).toEqual({
        subtotalCents: 5000,
        shippingCents: 0,
        vatIncludedCents: 833,
        totalCents: 5000,
        freeShippingRemainingCents: 0,
      });
    });
  });

  describe('a logged-in user', () => {
    it('has one cart, found by the access token, and no cookie is involved', async () => {
      const user = await createUser(testApp.db);
      const headers = await authHeaders(user);
      const variant = await createVariant(testApp.db, { stock: 20 });

      const empty = await http().get('/api/v1/cart').set(headers).expect(200);
      expect(cartOf(empty).id).toBe(NO_CART_ID);
      const first = await http()
        .post('/api/v1/cart/items')
        .set(headers)
        .send({ variantId: variant.id, quantity: 2 })
        .expect(201);
      const second = await http()
        .post('/api/v1/cart/items')
        .set(headers)
        .send({ variantId: variant.id })
        .expect(201);

      expect(first.headers['set-cookie']).toBeUndefined();
      expect(cartOf(second).id).toBe(cartOf(first).id);
      expect(cartOf(second).lines[0].quantity).toBe(3);
      expect(await testApp.db.select().from(carts).where(eq(carts.userId, user.id))).toHaveLength(
        1,
      );
    });

    it('ignores a leftover guest cookie, and does not touch that guest cart', async () => {
      const user = await createUser(testApp.db);
      const variant = await createVariant(testApp.db, { stock: 20 });
      const guestToken = tokenOf(await addAsGuest(variant.id, 4).expect(201)).value;

      const response = await http()
        .post('/api/v1/cart/items')
        .set(await authHeaders(user))
        .set('Cookie', `cart_token=${guestToken}`)
        .set('Origin', ORIGIN)
        .send({ variantId: variant.id })
        .expect(201);

      expect(cartOf(response).lines[0].quantity).toBe(1);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(
        cartOf(await guestCall('get', '/cart', guestToken).expect(200)).lines[0].quantity,
      ).toBe(4);
    });

    it('is refused with 401 when the access token is invalid, never served as a guest', async () => {
      await http().get('/api/v1/cart').set('Authorization', 'Bearer not-a-token').expect(401);
      await http()
        .post('/api/v1/cart/items')
        .set('Authorization', 'Bearer not-a-token')
        .send({})
        .expect(401);
    });
  });

  it('is never cached by a shared cache', async () => {
    const response = await http().get('/api/v1/cart').expect(200);

    expect(String(response.headers['cache-control'] ?? '')).not.toMatch(/public|max-age=[1-9]/);
  });
});
