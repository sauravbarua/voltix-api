import { eq } from 'drizzle-orm';
import request from 'supertest';
import { orders } from '../../src/database/schema';
import type { AdminOrder, AdminOrderPage } from '../../src/modules/orders/admin-order.types';
import type { Order } from '../../src/modules/orders/order.types';
import { createAddress, createOrder, createUser, createVariant, fillCart } from '../factories';
import { unique } from '../factories/unique';
import { authHeaders } from '../helpers/auth';
import { startCheckoutApp, type CheckoutTestApp } from '../helpers/checkout-app';
import { queuedEmailsTo } from '../helpers/email-queue';

describe('admin orders and fulfilment', () => {
  let testApp: CheckoutTestApp;
  let admin: { Authorization: string };
  const http = () => request(testApp.app.getHttpServer());
  const asAdmin = {
    get: (path: string) => http().get(`/api/v1/admin/orders${path}`).set(admin),
    post: (path: string) => http().post(`/api/v1/admin/orders${path}`).set(admin),
  };

  /** An order of its own customer, with an email only this test knows, in the given status. */
  async function orderIn(status: Order['status']) {
    const order = await createOrder(testApp.db, { status });
    const email = `${unique('buyer')}@example.test`;
    await testApp.db
      .update(orders)
      .set({ email, paidAt: status === 'PENDING_PAYMENT' ? null : new Date() })
      .where(eq(orders.id, order.id));
    return { ...order, email };
  }

  beforeAll(async () => {
    testApp = await startCheckoutApp();
    admin = await authHeaders(await createUser(testApp.db, { role: 'ADMIN' }));
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('access', () => {
    it('needs a login, and refuses a customer on every route', async () => {
      const order = await orderIn('PAID');
      const customer = await authHeaders(await createUser(testApp.db));

      for (const [method, path] of [
        ['get', ''],
        ['get', `/${order.id}`],
        ['post', `/${order.id}/ship`],
        ['post', `/${order.id}/deliver`],
      ] as const) {
        await http()[method](`/api/v1/admin/orders${path}`).expect(401);
        await http()[method](`/api/v1/admin/orders${path}`).set(customer).expect(403);
      }
      const stillPaid = await testApp.db.select().from(orders).where(eq(orders.id, order.id));
      expect(stillPaid[0].status).toBe('PAID');
    });

    it('keeps admins out of the customer routes', async () => {
      await http().get('/api/v1/orders').set(admin).expect(403);
    });
  });

  describe('GET /admin/orders', () => {
    it('lists newest first with the customer, the item count and the dates', async () => {
      const first = await orderIn('PAID');
      const second = await orderIn('PAID');

      const body = (await asAdmin.get('?pageSize=50').expect(200)).body as AdminOrderPage;

      const ids = body.items.map((item) => item.id);
      expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
      expect(body.items.find((item) => item.id === first.id)).toMatchObject({
        number: first.number,
        status: 'PAID',
        email: first.email,
        customerName: 'Test Customer',
        itemCount: 0,
        totalCents: 1000,
        shippedAt: null,
        deliveredAt: null,
      });
      expect(body.total).toBeGreaterThanOrEqual(2);
    });

    it('filters by status and searches the number and the email', async () => {
      const paid = await orderIn('PAID');
      const shipped = await orderIn('SHIPPED');

      const byEmail = (await asAdmin.get(`?search=${paid.email}`).expect(200))
        .body as AdminOrderPage;
      expect(byEmail.items.map((item) => item.id)).toEqual([paid.id]);

      const byNumber = (await asAdmin.get(`?search=${shipped.number.toLowerCase()}`).expect(200))
        .body as AdminOrderPage;
      expect(byNumber.items.map((item) => item.id)).toEqual([shipped.id]);

      const mixed = (await asAdmin.get(`?status=SHIPPED&search=${paid.email}`).expect(200))
        .body as AdminOrderPage;
      expect(mixed).toMatchObject({ items: [], total: 0 });

      const onlyShipped = (await asAdmin.get('?status=SHIPPED&pageSize=50').expect(200))
        .body as AdminOrderPage;
      expect(onlyShipped.items.length).toBeGreaterThan(0);
      expect(onlyShipped.items.every((item) => item.status === 'SHIPPED')).toBe(true);
    });

    it('treats % and _ in the search as plain characters', async () => {
      await orderIn('PAID');

      const body = (await asAdmin.get('?search=%25').expect(200)).body as AdminOrderPage;

      expect(body.total).toBe(0);
    });

    it('pages the results and refuses a bad query', async () => {
      await orderIn('PAID');
      await orderIn('PAID');

      const page = (await asAdmin.get('?pageSize=1&page=2').expect(200)).body as AdminOrderPage;
      expect(page).toMatchObject({ page: 2, pageSize: 1 });
      expect(page.items).toHaveLength(1);

      await asAdmin.get('?status=LOST').expect(400);
      await asAdmin.get('?pageSize=51').expect(400);
    });
  });

  describe('GET /admin/orders/:id', () => {
    it('returns the order with its customer, items and timeline, and no customer-only action', async () => {
      const variant = await createVariant(testApp.db, { stock: 5, priceCents: 1000 });
      const user = await createUser(testApp.db);
      const address = await createAddress(testApp.db, user.id);
      await fillCart(testApp.db, user.id, [
        { variantId: variant.id, quantity: 2, priceCents: 1000 },
      ]);
      const placed = await http()
        .post('/api/v1/checkout')
        .set(await authHeaders(user))
        .set('Idempotency-Key', unique('key'))
        .send({ shippingAddressId: address.id })
        .expect(201);
      const orderId = (placed.body as { order: Order }).order.id;
      await testApp.db
        .update(orders)
        .set({ status: 'PAID', paidAt: new Date() })
        .where(eq(orders.id, orderId));

      const body = (await asAdmin.get(`/${orderId}`).expect(200)).body as AdminOrder;

      expect(body).toMatchObject({
        id: orderId,
        status: 'PAID',
        email: user.email,
        customer: { id: user.id, firstName: 'Test', lastName: 'Customer' },
        canCancel: false,
        tracking: null,
      });
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({ quantity: 2, canReview: false });
      expect(body.timeline.map((step) => step.status)).toEqual(['PENDING_PAYMENT', 'PAID']);
    });

    it('answers 404 for an unknown order and 400 for a bad id', async () => {
      await asAdmin.get('/b0b0b0b0-0000-4000-8000-000000000000').expect(404);
      await asAdmin.get('/nope').expect(400);
    });
  });

  describe('POST /admin/orders/:id/ship', () => {
    it('ships a paid order, shows the tracking to the customer and queues the shipped email', async () => {
      const order = await orderIn('PAID');

      const body = (
        await asAdmin
          .post(`/${order.id}/ship`)
          .send({ carrier: ' Colissimo ', trackingNumber: '6A12345678901' })
          .expect(200)
      ).body as AdminOrder;

      expect(body).toMatchObject({
        status: 'SHIPPED',
        tracking: { carrier: 'Colissimo', trackingNumber: '6A12345678901' },
      });
      expect(body.timeline.map((step) => step.status)).toEqual([
        'PENDING_PAYMENT',
        'PAID',
        'SHIPPED',
      ]);

      const customer = (
        await http()
          .get(`/api/v1/orders/${order.id}`)
          .set(await authHeaders({ id: order.userId, role: 'CUSTOMER' }))
          .expect(200)
      ).body as Order;
      expect(customer).toMatchObject({
        status: 'SHIPPED',
        tracking: { carrier: 'Colissimo', trackingNumber: '6A12345678901' },
      });
      expect(customer.timeline.at(-1)?.status).toBe('SHIPPED');

      const emails = await queuedEmailsTo(testApp.app, order.email);
      expect(emails).toHaveLength(1);
      expect(emails[0]).toMatchObject({
        template: 'ORDER_SHIPPED',
        data: {
          orderId: order.id,
          orderNumber: order.number,
          carrier: 'Colissimo',
          trackingNumber: '6A12345678901',
        },
      });
    });

    it('ships without carrier or tracking number: no tracking, and the email still goes', async () => {
      const order = await orderIn('PAID');

      const body = (await asAdmin.post(`/${order.id}/ship`).send({}).expect(200))
        .body as AdminOrder;

      expect(body).toMatchObject({ status: 'SHIPPED', tracking: null });
      const emails = await queuedEmailsTo(testApp.app, order.email);
      expect(emails[0]).toMatchObject({
        template: 'ORDER_SHIPPED',
        data: { carrier: null, trackingNumber: null },
      });
    });

    it.each(['PENDING_PAYMENT', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'] as const)(
      'refuses an order in %s with 409 and changes nothing',
      async (status) => {
        const order = await orderIn(status);

        const response = await asAdmin
          .post(`/${order.id}/ship`)
          .send({ carrier: 'DHL' })
          .expect(409);

        expect(response.body).toMatchObject({ code: 'INVALID_ORDER_TRANSITION' });
        const [row] = await testApp.db.select().from(orders).where(eq(orders.id, order.id));
        expect(row).toMatchObject({ status, carrier: null, shippedAt: null });
        expect(await queuedEmailsTo(testApp.app, order.email)).toHaveLength(0);
      },
    );

    it('answers 404 for an unknown order, and 400 for a blank or oversized value', async () => {
      await asAdmin.post('/b0b0b0b0-0000-4000-8000-000000000000/ship').send({}).expect(404);
      const order = await orderIn('PAID');

      await asAdmin.post(`/${order.id}/ship`).send({ carrier: '   ' }).expect(400);
      await asAdmin
        .post(`/${order.id}/ship`)
        .send({ trackingNumber: 'x'.repeat(101) })
        .expect(400);

      const [row] = await testApp.db.select().from(orders).where(eq(orders.id, order.id));
      expect(row.status).toBe('PAID');
    });

    it('lets exactly one of several parallel requests ship the order, and sends one email', async () => {
      const order = await orderIn('PAID');

      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          asAdmin.post(`/${order.id}/ship`).send({ carrier: `Carrier ${index}` }),
        ),
      );

      expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
      expect(responses.filter((response) => response.status === 409)).toHaveLength(4);
      expect(await queuedEmailsTo(testApp.app, order.email)).toHaveLength(1);
    });
  });

  describe('POST /admin/orders/:id/deliver', () => {
    it('delivers a shipped order and completes the timeline', async () => {
      const order = await orderIn('PAID');
      await asAdmin
        .post(`/${order.id}/ship`)
        .send({ carrier: 'DHL', trackingNumber: 'JD0146' })
        .expect(200);

      const body = (await asAdmin.post(`/${order.id}/deliver`).expect(200)).body as AdminOrder;

      expect(body).toMatchObject({
        status: 'DELIVERED',
        tracking: { carrier: 'DHL', trackingNumber: 'JD0146' },
      });
      expect(body.timeline.map((step) => step.status)).toEqual([
        'PENDING_PAYMENT',
        'PAID',
        'SHIPPED',
        'DELIVERED',
      ]);
      const listed = (await asAdmin.get(`?search=${order.email}`).expect(200))
        .body as AdminOrderPage;
      expect(listed.items[0].deliveredAt).not.toBeNull();
    });

    it.each(['PENDING_PAYMENT', 'PAID', 'DELIVERED', 'CANCELLED', 'EXPIRED'] as const)(
      'refuses an order in %s with 409',
      async (status) => {
        const order = await orderIn(status);

        const response = await asAdmin.post(`/${order.id}/deliver`).expect(409);

        expect(response.body).toMatchObject({ code: 'INVALID_ORDER_TRANSITION' });
        const [row] = await testApp.db.select().from(orders).where(eq(orders.id, order.id));
        expect(row).toMatchObject({ status, deliveredAt: null });
      },
    );

    it('answers 404 for an unknown order', async () => {
      await asAdmin.post('/b0b0b0b0-0000-4000-8000-000000000000/deliver').expect(404);
    });
  });
});
