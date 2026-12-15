import request from 'supertest';
import { eq } from 'drizzle-orm';
import { orders } from '../../src/database/schema';
import type { Order } from '../../src/modules/orders/order.types';
import { createAddress, createUser, createVariant, fillCart } from '../factories';
import { unique } from '../factories/unique';
import { authHeaders } from '../helpers/auth';
import { startCheckoutApp, type CheckoutTestApp } from '../helpers/checkout-app';

describe('GET /orders/:id/invoice', () => {
  let testApp: CheckoutTestApp;
  const http = () => request(testApp.app.getHttpServer());

  async function shopper() {
    const variant = await createVariant(testApp.db, { stock: 5, priceCents: 1000 });
    const user = await createUser(testApp.db);
    const address = await createAddress(testApp.db, user.id);
    await fillCart(testApp.db, user.id, [{ variantId: variant.id, quantity: 2, priceCents: 1000 }]);
    const headers = await authHeaders(user);
    const response = await http()
      .post('/api/v1/checkout')
      .set(headers)
      .set('Idempotency-Key', unique('key'))
      .send({ shippingAddressId: address.id })
      .expect(201);
    const order = (response.body as { order: Order }).order;
    const call = (id = order.id, as = headers) =>
      http().get(`/api/v1/orders/${id}/invoice`).set(as);
    return {
      order,
      call,
      invoice: (id = order.id, as = headers) => call(id, as).responseType('blob'),
    };
  }
  const pay = (orderId: string) =>
    testApp.db
      .update(orders)
      .set({ status: 'PAID', paidAt: new Date() })
      .where(eq(orders.id, orderId));

  beforeAll(async () => {
    testApp = await startCheckoutApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('downloads the PDF of a paid order, never cached', async () => {
    const buyer = await shopper();
    await pay(buyer.order.id);

    const response = await buyer.invoice().expect(200);

    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="facture-FA-\d{4}-\d{6}\.pdf"$/,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    const pdf = (response.body as Buffer).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain(buyer.order.number.replace('VX-', 'FA-'));
  });

  it('answers 404 for an order that is not paid yet', async () => {
    const buyer = await shopper();
    const response = await buyer.call().expect(404);
    expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it("answers 404 for someone else's order, even a paid one", async () => {
    const buyer = await shopper();
    await pay(buyer.order.id);
    const other = await createUser(testApp.db);

    await buyer.call(buyer.order.id, await authHeaders(other)).expect(404);
  });

  it('needs a login, and refuses a bad id', async () => {
    const buyer = await shopper();
    await http().get(`/api/v1/orders/${buyer.order.id}/invoice`).expect(401);
    await buyer.call('not-an-id').expect(400);
  });
});
