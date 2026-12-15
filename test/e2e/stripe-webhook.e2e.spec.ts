import { eq } from 'drizzle-orm';
import request from 'supertest';
import { cartItems, orders, paymentEvents, productVariants } from '../../src/database/schema';
import { OrderLifecycle } from '../../src/modules/orders/order-lifecycle';
import { OrderPayments } from '../../src/modules/orders/order-payments.service';
import type { Order } from '../../src/modules/orders/order.types';
import { createAddress, createUser, createVariant, fillCart } from '../factories';
import { unique } from '../factories/unique';
import { authHeaders } from '../helpers/auth';
import { startCheckoutApp, type CheckoutTestApp } from '../helpers/checkout-app';
import { queuedEmailsTo } from '../helpers/email-queue';
import { stockMismatches } from '../helpers/inventory-db';
import {
  checkoutEvent,
  signedStripeEvent,
  type StripeEventBody,
} from '../helpers/stripe-signature';

describe('POST /webhooks/stripe', () => {
  let testApp: CheckoutTestApp;
  const http = () => request(testApp.app.getHttpServer());

  /** Stripe's side: a signed delivery of an event. */
  const deliver = (
    event: StripeEventBody,
    options: Parameters<typeof signedStripeEvent>[1] = {},
  ) => {
    const { body, signature } = signedStripeEvent(event, options);
    return http()
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', signature)
      .send(body);
  };

  /** A customer who has checked out: a pending order that holds its stock. */
  async function checkedOut(stock = 5, quantity = 2) {
    const variant = await createVariant(testApp.db, { stock, priceCents: 1000 });
    const other = await createVariant(testApp.db, { stock: 5, priceCents: 500 });
    const user = await createUser(testApp.db);
    const address = await createAddress(testApp.db, user.id);
    await fillCart(testApp.db, user.id, [
      { variantId: variant.id, quantity, priceCents: 1000 },
      { variantId: other.id, quantity: 1, priceCents: 500 },
    ]);
    const response = await http()
      .post('/api/v1/checkout')
      .set(await authHeaders(user))
      .set('Idempotency-Key', unique('key'))
      .send({ shippingAddressId: address.id })
      .expect(201);
    const order = (response.body as { order: Order }).order;
    return {
      variant,
      other,
      user,
      order: { ...order, email: user.email },
      paymentIntentId: `pi_test_${order.id}`,
    };
  }

  const orderRow = async (id: string) =>
    (await testApp.db.select().from(orders).where(eq(orders.id, id)))[0];
  const stockOf = async (variantId: string) =>
    (await testApp.db.select().from(productVariants).where(eq(productVariants.id, variantId)))[0]
      .stockAvailable;
  const eventRow = async (id: string) =>
    (await testApp.db.select().from(paymentEvents).where(eq(paymentEvents.id, id)))[0];
  const emailsTo = async (email: string) => queuedEmailsTo(testApp.app, email);
  const expire = (orderId: string) => testApp.app.get(OrderLifecycle).expire(orderId);

  beforeAll(async () => {
    testApp = await startCheckoutApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });
  afterEach(async () => {
    expect(await stockMismatches(testApp.db.$client)).toEqual([]);
  });

  describe('signature', () => {
    it('refuses a missing, wrong, stale or tampered signature with 400 and processes nothing', async () => {
      const { order, paymentIntentId } = await checkedOut();
      const event = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentIntentId },
        'evt_bad_signature',
      );

      await http()
        .post('/api/v1/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify(event))
        .expect(400);
      await deliver(event, { secret: 'whsec_somebody_else' }).expect(400);
      await deliver(event, { timestamp: Math.floor(Date.now() / 1000) - 3600 }).expect(400);
      const signed = signedStripeEvent(event);
      await http()
        .post('/api/v1/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', signed.signature)
        .send(signed.body.replace('"paid"', '"unpaid"'))
        .expect(400);

      expect((await orderRow(order.id)).status).toBe('PENDING_PAYMENT');
      expect(await eventRow('evt_bad_signature')).toBeUndefined();
    });

    it('is not throttled and needs no login or origin', async () => {
      const event = checkoutEvent('checkout.session.completed', {
        orderId: unique('x'),
        paymentStatus: 'unpaid',
      });
      for (let i = 0; i < 3; i += 1) await deliver({ ...event, id: unique('evt') }).expect(200);
    });
  });

  describe('checkout.session.completed', () => {
    it('pays a pending order, clears only the bought lines from the cart and queues the confirmation', async () => {
      const { order, user, variant, paymentIntentId } = await checkedOut();
      const extra = await createVariant(testApp.db, { stock: 3, priceCents: 700 });
      await fillCart(testApp.db, user.id, [{ variantId: extra.id, quantity: 1, priceCents: 700 }]);
      const event = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentIntentId },
        unique('evt'),
      );

      const response = await deliver(event).expect(200);
      expect(response.body).toEqual({ received: true });

      expect(await orderRow(order.id)).toMatchObject({
        status: 'PAID',
        stripePaymentIntentId: paymentIntentId,
        paidAt: expect.any(Date) as Date,
      });
      expect(await stockOf(variant.id)).toBe(3);
      const cart = await testApp.db.select().from(cartItems);
      expect(cart.filter((item) => item.variantId === extra.id)).toHaveLength(1);
      expect(cart.filter((item) => item.variantId === variant.id)).toHaveLength(0);

      const mails = await emailsTo(order.email);
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatchObject({
        template: 'ORDER_CONFIRMATION',
        data: {
          orderNumber: order.number,
          totalCents: order.totalCents,
          lines: [expect.anything(), expect.anything()],
        },
      });
      const invoice = (mails[0].data as { invoice?: { filename: string; pdfBase64: string } })
        .invoice;
      expect(invoice?.filename).toMatch(/^facture-FA-.+\.pdf$/);
      expect(Buffer.from(invoice?.pdfBase64 ?? '', 'base64').toString('latin1')).toMatch(
        /^%PDF-1\.4/,
      );
      expect(await eventRow(event.id)).toMatchObject({
        outcome: 'PAID',
        processedAt: expect.any(Date) as Date,
      });
    });

    it('ignores a session that is not paid yet, and one that is not ours', async () => {
      const { order } = await checkedOut();
      const unpaid = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentStatus: 'unpaid' },
        unique('evt'),
      );
      await deliver(unpaid).expect(200);
      expect((await orderRow(order.id)).status).toBe('PENDING_PAYMENT');

      const foreign = checkoutEvent(
        'checkout.session.completed',
        { orderId: 'not-an-order', paymentIntentId: 'pi_x' },
        unique('evt'),
      );
      await deliver(foreign).expect(200);
    });

    it('answers 200 to an event type it does not handle and logs it', async () => {
      const id = unique('evt');
      await deliver({ id, object: 'event', type: 'customer.created', data: { object: {} } }).expect(
        200,
      );
      expect(await eventRow(id)).toMatchObject({ type: 'customer.created', outcome: 'IGNORED' });
    });
  });

  describe('checkout.session.expired', () => {
    it('expires a pending order and gives the stock back, once', async () => {
      const { order, variant } = await checkedOut();
      const event = checkoutEvent('checkout.session.expired', { orderId: order.id }, unique('evt'));
      await deliver(event).expect(200);
      expect((await orderRow(order.id)).status).toBe('EXPIRED');
      expect(await stockOf(variant.id)).toBe(5);
      await deliver(
        checkoutEvent('checkout.session.expired', { orderId: order.id }, unique('evt')),
      ).expect(200);
      expect(await stockOf(variant.id)).toBe(5);
    });
  });

  describe('duplicates and races', () => {
    it('handles the same event delivered many times at once exactly once', async () => {
      const { order, variant, paymentIntentId } = await checkedOut();
      const event = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentIntentId },
        unique('evt'),
      );

      const responses = await Promise.all(Array.from({ length: 6 }, () => deliver(event)));

      expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      expect((await orderRow(order.id)).status).toBe('PAID');
      expect(await stockOf(variant.id)).toBe(3);
      expect(await emailsTo(order.email)).toHaveLength(1);
    });

    it('treats a second event for an already paid order as nothing to do', async () => {
      const { order, paymentIntentId } = await checkedOut();
      await deliver(
        checkoutEvent(
          'checkout.session.completed',
          { orderId: order.id, paymentIntentId },
          unique('evt'),
        ),
      ).expect(200);
      await deliver(
        checkoutEvent(
          'checkout.session.completed',
          { orderId: order.id, paymentIntentId },
          unique('evt'),
        ),
      ).expect(200);
      expect(await emailsTo(order.email)).toHaveLength(1);
      expect(testApp.stripe.refunds).not.toContainEqual(
        expect.objectContaining({ orderId: order.id }),
      );
    });

    it('lets the payment and the expiry job race: the order ends paid whichever one wins', async () => {
      const { order, variant, paymentIntentId } = await checkedOut(2, 2);
      const event = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentIntentId },
        unique('evt'),
      );

      await Promise.all([deliver(event).expect(200), expire(order.id)]);

      const row = await orderRow(order.id);
      expect(row.status).toBe('PAID');
      expect(row.stripePaymentIntentId).toBe(paymentIntentId);
      expect(await stockOf(variant.id)).toBe(0);
      expect(await emailsTo(order.email)).toHaveLength(1);
    });
  });

  describe('paid after expiry', () => {
    it('pays the order again when its stock can be taken again', async () => {
      const { order, variant, other, paymentIntentId } = await checkedOut();
      await expire(order.id);
      expect(await stockOf(variant.id)).toBe(5);

      await deliver(
        checkoutEvent(
          'checkout.session.completed',
          { orderId: order.id, paymentIntentId },
          unique('evt'),
        ),
      ).expect(200);

      expect(await orderRow(order.id)).toMatchObject({
        status: 'PAID',
        stripePaymentIntentId: paymentIntentId,
        cancelReason: null,
      });
      expect(await stockOf(variant.id)).toBe(3);
      expect(await stockOf(other.id)).toBe(4);
      expect(testApp.stripe.refunds).not.toContainEqual(
        expect.objectContaining({ orderId: order.id }),
      );
      expect(await emailsTo(order.email)).toMatchObject([{ template: 'ORDER_CONFIRMATION' }]);
    });

    it('refunds the payment and cancels the order when the stock is gone', async () => {
      const { order, variant, other, paymentIntentId } = await checkedOut(2, 2);
      await expire(order.id);
      await testApp.db
        .update(productVariants)
        .set({ stockAvailable: 1 })
        .where(eq(productVariants.id, variant.id));
      // Keep the ledger consistent with the direct edit: one unit left in the ledger, too.
      await testApp.db.$client.query(
        `insert into stock_movements (variant_id, delta, type) values ($1, -1, 'ADJUSTMENT')`,
        [variant.id],
      );

      await deliver(
        checkoutEvent(
          'checkout.session.completed',
          { orderId: order.id, paymentIntentId },
          unique('evt'),
        ),
      ).expect(200);

      expect(await orderRow(order.id)).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'PAID_AFTER_EXPIRY_REFUNDED',
        stripePaymentIntentId: paymentIntentId,
        cancelledAt: expect.any(Date) as Date,
      });
      expect(testApp.stripe.refunds.filter((r) => r.orderId === order.id)).toEqual([
        { paymentIntentId, orderId: order.id },
      ]);
      // Nothing stayed reserved: the failed re-reserve was undone as a whole.
      expect(await stockOf(variant.id)).toBe(1);
      expect(await stockOf(other.id)).toBe(5);
      const mails = await emailsTo(order.email);
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatchObject({
        template: 'REFUND_NOTICE',
        data: { orderNumber: order.number, amountCents: order.totalCents },
      });
    });

    it('sends one refund notice when the same payment is delivered twice after the stock is gone', async () => {
      const { order, variant, paymentIntentId } = await checkedOut(2, 2);
      await expire(order.id);
      await testApp.db
        .update(productVariants)
        .set({ stockAvailable: 0 })
        .where(eq(productVariants.id, variant.id));
      await testApp.db.$client.query(
        `insert into stock_movements (variant_id, delta, type) values ($1, -2, 'ADJUSTMENT')`,
        [variant.id],
      );

      await Promise.all([
        deliver(
          checkoutEvent(
            'checkout.session.completed',
            { orderId: order.id, paymentIntentId },
            unique('evt'),
          ),
        ).expect(200),
        deliver(
          checkoutEvent(
            'checkout.session.completed',
            { orderId: order.id, paymentIntentId },
            unique('evt'),
          ),
        ).expect(200),
      ]);

      expect((await orderRow(order.id)).status).toBe('CANCELLED');
      expect(await emailsTo(order.email)).toHaveLength(1);
    });
  });

  describe('failures are retried by Stripe', () => {
    it('answers 500 and keeps the event unfinished when handling fails, then completes it on the next delivery', async () => {
      const { order, paymentIntentId } = await checkedOut();
      const event = checkoutEvent(
        'checkout.session.completed',
        { orderId: order.id, paymentIntentId },
        unique('evt'),
      );
      const spy = vi
        .spyOn(testApp.app.get(OrderPayments), 'recordPayment')
        .mockRejectedValueOnce(new Error('database is down'));

      await deliver(event).expect(500);
      expect(await eventRow(event.id)).toMatchObject({ processedAt: null, outcome: null });
      expect((await orderRow(order.id)).status).toBe('PENDING_PAYMENT');

      await deliver(event).expect(200);
      expect(await eventRow(event.id)).toMatchObject({ outcome: 'PAID' });
      expect((await orderRow(order.id)).status).toBe('PAID');
      spy.mockRestore();
    });
  });
});
