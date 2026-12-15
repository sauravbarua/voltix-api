import { eq } from 'drizzle-orm';
import request from 'supertest';
import { cartItems, carts, orderItems, orders, productVariants } from '../../src/database/schema';
import { OrderLifecycle } from '../../src/modules/orders/order-lifecycle';
import type { Order } from '../../src/modules/orders/order.types';
import { createAddress, createOrder, createUser, createVariant, fillCart } from '../factories';
import { authHeaders } from '../helpers/auth';
import { startCheckoutApp, type CheckoutTestApp } from '../helpers/checkout-app';
import { stockMismatches } from '../helpers/inventory-db';
import { unique } from '../factories/unique';

type ErrorBody = { code: string };
type CheckoutBody = { order: Order; checkoutUrl: string | null };
type OrderPage = { items: Order[]; page: number; pageSize: number; total: number };

describe('checkout and orders', () => {
  let testApp: CheckoutTestApp;
  const http = () => request(testApp.app.getHttpServer());

  /** A verified customer with an address and a cart, and the calls they make. */
  async function shopper(
    lines: { variantId: string; quantity: number; priceCents: number }[] = [],
    options: { emailVerified?: boolean } = {},
  ) {
    const user = await createUser(testApp.db, { emailVerified: options.emailVerified });
    const address = await createAddress(testApp.db, user.id);
    if (lines.length > 0) await fillCart(testApp.db, user.id, lines);
    const headers = await authHeaders(user);
    return {
      user,
      address,
      headers,
      checkout: (key: string | null = unique('key'), addressId: string = address.id) => {
        const call = http()
          .post('/api/v1/checkout')
          .set(headers)
          .send({ shippingAddressId: addressId });
        return key === null ? call : call.set('Idempotency-Key', key);
      },
      order: (id: string) => http().get(`/api/v1/orders/${id}`).set(headers),
      cancel: (id: string) => http().post(`/api/v1/orders/${id}/cancel`).set(headers),
    };
  }

  const line = (variant: { id: string; priceCents: number }, quantity = 1) => ({
    variantId: variant.id,
    quantity,
    priceCents: variant.priceCents,
  });
  const stockOf = async (variantId: string) =>
    (await testApp.db.select().from(productVariants).where(eq(productVariants.id, variantId)))[0]
      .stockAvailable;
  const cartOf = async (userId: string) =>
    (await testApp.db.select().from(carts).where(eq(carts.userId, userId)))[0];
  const ordersOf = (userId: string) =>
    testApp.db.select().from(orders).where(eq(orders.userId, userId));
  const expectLedgerToMatch = async () =>
    expect(await stockMismatches(testApp.db.$client)).toEqual([]);

  beforeAll(async () => {
    testApp = await startCheckoutApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('POST /checkout', () => {
    it('creates a pending order from the cart: snapshots, totals, reserved stock and a payment link', async () => {
      const phone = await createVariant(testApp.db, { stock: 5, priceCents: 1000 });
      const buyer = await shopper([line(phone, 2)]);

      const response = await buyer.checkout().expect(201);
      const { order, checkoutUrl } = response.body as CheckoutBody;

      expect(order).toMatchObject({
        status: 'PENDING_PAYMENT',
        number: expect.stringMatching(/^VX-\d{4}-\d{6}$/) as string,
        subtotalCents: 2000,
        shippingCents: 490,
        totalCents: 2490,
        vatIncludedCents: 415,
        canCancel: true,
        paidAt: null,
        tracking: null,
        shippingAddress: {
          firstName: 'Camille',
          city: 'Paris',
          country: 'FR',
          postalCode: '75002',
        },
        timeline: [{ status: 'PENDING_PAYMENT' }],
      });
      expect(order.expiresAt).not.toBeNull();
      expect(order.items).toMatchObject([
        {
          sku: phone.sku,
          unitPriceCents: 1000,
          quantity: 2,
          lineTotalCents: 2000,
          canReview: false,
        },
      ]);
      expect(checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//);

      expect(await stockOf(phone.id)).toBe(3);
      await expectLedgerToMatch();
      const [row] = await ordersOf(buyer.user.id);
      expect(row.stripeCheckoutSessionId).toBe(checkoutUrl?.split('/').pop());
      // The cart stays until the payment succeeds (Phase 12).
      const cartLines = await testApp.db
        .select()
        .from(cartItems)
        .innerJoin(carts, eq(carts.id, cartItems.cartId))
        .where(eq(carts.userId, buyer.user.id));
      expect(cartLines).toHaveLength(1);
    });

    it('sends Stripe the order snapshot: one line per item and the shipping fee as a line of its own', async () => {
      const variant = await createVariant(testApp.db, { stock: 5, priceCents: 1000 });
      const buyer = await shopper([line(variant)]);

      await buyer.checkout().expect(201);

      const sent = testApp.stripe.created.at(-1);
      expect(sent).toMatchObject({
        email: buyer.user.email,
        shippingCents: 490,
        items: [{ unitAmountCents: 1000, quantity: 1 }],
      });
    });

    it('ships free from the threshold', async () => {
      const variant = await createVariant(testApp.db, { stock: 5, priceCents: 2500 });
      const buyer = await shopper([line(variant, 2)]);

      const { order } = (await buyer.checkout().expect(201)).body as CheckoutBody;

      expect(order).toMatchObject({
        subtotalCents: 5000,
        shippingCents: 0,
        totalCents: 5000,
        vatIncludedCents: 833,
      });
    });

    it('returns the same order and link, with a 200, when the key is sent again', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant)]);
      const key = unique('key');
      const first = (await buyer.checkout(key).expect(201)).body as CheckoutBody;

      const second = (await buyer.checkout(key).expect(200)).body as CheckoutBody;

      expect(second.order.id).toBe(first.order.id);
      expect(second.checkoutUrl).toBe(first.checkoutUrl);
      expect(await ordersOf(buyer.user.id)).toHaveLength(1);
      expect(await stockOf(variant.id)).toBe(4);
    });

    it('needs the Idempotency-Key header', async () => {
      const buyer = await shopper([line(await createVariant(testApp.db))]);

      const response = await buyer.checkout(null).expect(400);

      expect((response.body as ErrorBody).code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      expect(await ordersOf(buyer.user.id)).toHaveLength(0);
    });

    it('refuses a body that is not an address id, and ignores any price the client adds', async () => {
      const variant = await createVariant(testApp.db, { stock: 5, priceCents: 1000 });
      const buyer = await shopper([line(variant)]);
      await http()
        .post('/api/v1/checkout')
        .set(buyer.headers)
        .set('Idempotency-Key', unique('key'))
        .send({ shippingAddressId: 'nope' })
        .expect(400);

      const response = await http()
        .post('/api/v1/checkout')
        .set(buyer.headers)
        .set('Idempotency-Key', unique('key'))
        .send({ shippingAddressId: buyer.address.id, totalCents: 1, shippingCents: 0 })
        .expect(201);

      expect((response.body as CheckoutBody).order.totalCents).toBe(1490);
    });

    it('refuses an empty cart, and a user who has no cart at all', async () => {
      const noCart = await shopper();
      const emptied = await shopper([line(await createVariant(testApp.db))]);
      await testApp.db
        .delete(cartItems)
        .where(eq(cartItems.cartId, (await cartOf(emptied.user.id)).id));

      expect(((await noCart.checkout().expect(409)).body as ErrorBody).code).toBe('CART_EMPTY');
      expect(((await emptied.checkout().expect(409)).body as ErrorBody).code).toBe('CART_EMPTY');
    });

    it('refuses a cart with a line that can no longer be bought', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant)]);
      await testApp.db
        .update(productVariants)
        .set({ isActive: false })
        .where(eq(productVariants.id, variant.id));

      const response = await buyer.checkout().expect(409);

      expect((response.body as ErrorBody).code).toBe('VARIANT_UNAVAILABLE');
      expect(await ordersOf(buyer.user.id)).toHaveLength(0);
    });

    it('refuses when the stock is short, and leaves the stock, the ledger and the orders untouched', async () => {
      const plenty = await createVariant(testApp.db, { stock: 5 });
      const scarce = await createVariant(testApp.db, { stock: 1 });
      const buyer = await shopper([line(plenty), line(scarce, 2)]);

      const response = await buyer.checkout().expect(409);

      expect((response.body as ErrorBody).code).toBe('INSUFFICIENT_STOCK');
      expect(await stockOf(plenty.id)).toBe(5);
      expect(await stockOf(scarce.id)).toBe(1);
      expect(await ordersOf(buyer.user.id)).toHaveLength(0);
      await expectLedgerToMatch();
    });

    it("refuses someone else's address, and an address that does not exist", async () => {
      const buyer = await shopper([line(await createVariant(testApp.db))]);
      const stranger = await shopper();

      await buyer.checkout(unique('key'), stranger.address.id).expect(404);
      await buyer.checkout(unique('key'), 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90').expect(404);
      expect(await ordersOf(buyer.user.id)).toHaveLength(0);
    });

    it('is for verified customers only', async () => {
      const variant = await createVariant(testApp.db);
      const unverified = await shopper([line(variant)], { emailVerified: false });
      const admin = await createUser(testApp.db, { role: 'ADMIN' });

      expect(((await unverified.checkout().expect(403)).body as ErrorBody).code).toBe(
        'EMAIL_NOT_VERIFIED',
      );
      await http()
        .post('/api/v1/checkout')
        .set(await authHeaders(admin))
        .set('Idempotency-Key', 'k')
        .send({ shippingAddressId: unverified.address.id })
        .expect(403);
      await http()
        .post('/api/v1/checkout')
        .set('Idempotency-Key', 'k')
        .send({ shippingAddressId: unverified.address.id })
        .expect(401);
      expect(await ordersOf(unverified.user.id)).toHaveLength(0);
    });

    it('expires the order and gives the stock back when Stripe fails, then lets the customer try again', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant, 2)]);
      const key = unique('key');
      testApp.stripe.failNextCreate = true;

      const failed = await buyer.checkout(key).expect(502);

      expect((failed.body as ErrorBody).code).toBe('PAYMENT_PROVIDER_ERROR');
      expect(await ordersOf(buyer.user.id)).toMatchObject([{ status: 'EXPIRED' }]);
      expect(await stockOf(variant.id)).toBe(5);
      await expectLedgerToMatch();

      // The same key now names an expired order: it is returned with no payment link, and a new key starts over.
      const replay = (await buyer.checkout(key).expect(200)).body as CheckoutBody;
      expect(replay).toMatchObject({
        order: { status: 'EXPIRED', expiresAt: null, canCancel: false },
        checkoutUrl: null,
      });
      await buyer.checkout().expect(201);
      expect(await stockOf(variant.id)).toBe(3);
    });

    it('replaces the order still waiting for payment: its stock goes back and its payment page is closed', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant, 2)]);
      const first = (await buyer.checkout().expect(201)).body as CheckoutBody;
      const [firstRow] = await ordersOf(buyer.user.id);

      const second = (await buyer.checkout().expect(201)).body as CheckoutBody;

      expect(second.order.id).not.toBe(first.order.id);
      const rows = await ordersOf(buyer.user.id);
      expect(rows.filter((row) => row.status === 'PENDING_PAYMENT').map((row) => row.id)).toEqual([
        second.order.id,
      ]);
      expect(rows.find((row) => row.id === first.order.id)?.status).toBe('EXPIRED');
      expect(testApp.stripe.expired).toContain(firstRow.stripeCheckoutSessionId);
      expect(await stockOf(variant.id)).toBe(3);
      await expectLedgerToMatch();
    });

    it('keeps one pending order and one reservation when the same customer checks out 5 times at once', async () => {
      const variant = await createVariant(testApp.db, { stock: 10 });
      const buyer = await shopper([line(variant, 2)]);

      const responses = await Promise.all(Array.from({ length: 5 }, () => buyer.checkout()));

      // 409: another checkout held the cart. 502: a newer checkout replaced this order before its payment page was stored.
      const codes: Record<number, string> = {
        409: 'CHECKOUT_IN_PROGRESS',
        502: 'PAYMENT_PROVIDER_ERROR',
      };
      for (const response of responses) expect([201, 409, 502]).toContain(response.status);
      expect(responses.some((response) => response.status === 201)).toBe(true);
      for (const response of responses.filter((r) => r.status !== 201)) {
        expect((response.body as ErrorBody).code).toBe(codes[response.status]);
      }
      const rows = await ordersOf(buyer.user.id);
      expect(rows.filter((row) => row.status === 'PENDING_PAYMENT')).toHaveLength(1);
      expect(await stockOf(variant.id)).toBe(8);
      await expectLedgerToMatch();
    });

    it('sells the last unit once when 20 customers check out for it at the same time', async () => {
      const last = await createVariant(testApp.db, { stock: 1, priceCents: 1000 });
      const buyers = await Promise.all(Array.from({ length: 20 }, () => shopper([line(last)])));

      const responses = await Promise.all(buyers.map((buyer) => buyer.checkout()));

      expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
      const refused = responses.filter((response) => response.status !== 201);
      expect(refused).toHaveLength(19);
      for (const response of refused) {
        expect(response.status).toBe(409);
        expect((response.body as ErrorBody).code).toBe('INSUFFICIENT_STOCK');
      }
      expect(await stockOf(last.id)).toBe(0);
      const held = await testApp.db
        .select()
        .from(orderItems)
        .where(eq(orderItems.variantId, last.id));
      expect(held).toHaveLength(1);
      await expectLedgerToMatch();
    });
  });

  describe('GET /orders and GET /orders/:id', () => {
    it("lists the customer's own orders, newest first, with the page", async () => {
      const buyer = await shopper();
      for (const status of ['PAID', 'SHIPPED', 'EXPIRED'] as const) {
        await createOrder(testApp.db, { userId: buyer.user.id, status });
      }
      await createOrder(testApp.db, { status: 'PAID' });

      const first = (await http().get('/api/v1/orders?pageSize=2').set(buyer.headers).expect(200))
        .body as OrderPage;
      const second = (
        await http().get('/api/v1/orders?pageSize=2&page=2').set(buyer.headers).expect(200)
      ).body as OrderPage;

      expect(first).toMatchObject({ page: 1, pageSize: 2, total: 3 });
      expect(first.items.map((order) => order.status)).toEqual(['EXPIRED', 'SHIPPED']);
      expect(second.items.map((order) => order.status)).toEqual(['PAID']);
    });

    it('shows an empty list, and refuses a page size above 50', async () => {
      const buyer = await shopper();

      expect((await http().get('/api/v1/orders').set(buyer.headers).expect(200)).body).toEqual({
        items: [],
        page: 1,
        pageSize: 10,
        total: 0,
      });
      await http().get('/api/v1/orders?pageSize=51').set(buyer.headers).expect(400);
    });

    it("returns an order to its owner only: another customer's order does not exist, and admins use their own routes", async () => {
      const owner = await shopper();
      const other = await shopper();
      const admin = await createUser(testApp.db, { role: 'ADMIN' });
      const order = await createOrder(testApp.db, { userId: owner.user.id, status: 'PAID' });

      expect(((await owner.order(order.id).expect(200)).body as Order).id).toBe(order.id);
      await other.order(order.id).expect(404);
      await http()
        .get(`/api/v1/orders/${order.id}`)
        .set(await authHeaders(admin))
        .expect(403);
      await http().get(`/api/v1/orders/${order.id}`).expect(401);
      await owner.order('not-a-uuid').expect(400);
    });
  });

  describe('POST /orders/:id/cancel', () => {
    it('cancels the order waiting for payment, gives the stock back and closes the payment page', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant, 2)]);
      const { order } = (await buyer.checkout().expect(201)).body as CheckoutBody;
      const [row] = await ordersOf(buyer.user.id);

      const cancelled = (await buyer.cancel(order.id).expect(200)).body as Order;

      expect(cancelled).toMatchObject({ status: 'CANCELLED', canCancel: false, expiresAt: null });
      expect(cancelled.timeline.map((step) => step.status)).toEqual([
        'PENDING_PAYMENT',
        'CANCELLED',
      ]);
      expect(await stockOf(variant.id)).toBe(5);
      expect(testApp.stripe.expired).toContain(row.stripeCheckoutSessionId);
      expect((await ordersOf(buyer.user.id))[0]).toMatchObject({
        cancelReason: 'CUSTOMER_CANCELLED',
      });
      await expectLedgerToMatch();
    });

    it('refuses a second cancel and an order that is no longer pending', async () => {
      const buyer = await shopper([line(await createVariant(testApp.db))]);
      const { order } = (await buyer.checkout().expect(201)).body as CheckoutBody;
      await buyer.cancel(order.id).expect(200);
      const paid = await createOrder(testApp.db, { userId: buyer.user.id, status: 'PAID' });

      expect(((await buyer.cancel(order.id).expect(409)).body as ErrorBody).code).toBe(
        'ORDER_NOT_CANCELLABLE',
      );
      expect(((await buyer.cancel(paid.id).expect(409)).body as ErrorBody).code).toBe(
        'ORDER_NOT_CANCELLABLE',
      );
    });

    it("refuses someone else's order as if it did not exist, and changes nothing", async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const owner = await shopper([line(variant)]);
      const other = await shopper();
      const { order } = (await owner.checkout().expect(201)).body as CheckoutBody;

      await other.cancel(order.id).expect(404);

      expect((await owner.order(order.id).expect(200)).body).toMatchObject({
        status: 'PENDING_PAYMENT',
      });
      expect(await stockOf(variant.id)).toBe(4);
    });
  });

  describe('leaving the pending state', () => {
    it('restores the stock once when expiry, cancel and a new checkout race on the same order', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const buyer = await shopper([line(variant, 2)]);
      const { order } = (await buyer.checkout().expect(201)).body as CheckoutBody;
      const lifecycle = testApp.app.get(OrderLifecycle);

      const outcomes = await Promise.all([
        lifecycle.expire(order.id),
        lifecycle.expire(order.id),
        lifecycle.cancel(order.id, buyer.user.id),
        lifecycle.cancel(order.id, buyer.user.id),
        lifecycle.expire(order.id),
      ]);

      expect(outcomes.filter(Boolean)).toHaveLength(1);
      expect(await stockOf(variant.id)).toBe(5);
      await expectLedgerToMatch();
    });

    it('expires orders past their time, and orders that never got a payment session, and only those', async () => {
      const variant = await createVariant(testApp.db, { stock: 5 });
      const late = await shopper([line(variant, 2)]);
      const { order } = (await late.checkout().expect(201)).body as CheckoutBody;
      await testApp.db
        .update(orders)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(orders.id, order.id));

      const crashed = await createOrder(testApp.db);
      await testApp.db
        .update(orders)
        .set({ createdAt: new Date(Date.now() - 5 * 60 * 1000) })
        .where(eq(orders.id, crashed.id));
      const justCreated = await createOrder(testApp.db);
      const waiting = await shopper([line(await createVariant(testApp.db, { stock: 5 }))]);
      const live = (await waiting.checkout().expect(201)).body as CheckoutBody;

      const expired = await testApp.app.get(OrderLifecycle).expireStale();

      expect(expired).toBeGreaterThanOrEqual(2);
      const statusOf = async (id: string) =>
        (await testApp.db.select().from(orders).where(eq(orders.id, id)))[0].status;
      expect(await statusOf(order.id)).toBe('EXPIRED');
      expect(await statusOf(crashed.id)).toBe('EXPIRED');
      expect(await statusOf(justCreated.id)).toBe('PENDING_PAYMENT');
      expect(await statusOf(live.order.id)).toBe('PENDING_PAYMENT');
      expect(await stockOf(variant.id)).toBe(5);
      await expectLedgerToMatch();
    });
  });
});
