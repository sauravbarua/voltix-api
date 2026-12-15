import request from 'supertest';
import { createAddress, createUser } from '../factories';
import { authHeaders } from '../helpers/auth';
import { startCheckoutApp, type CheckoutTestApp } from '../helpers/checkout-app';

describe('checkout throttle', () => {
  let testApp: CheckoutTestApp;

  beforeAll(async () => {
    testApp = await startCheckoutApp({ throttled: true });
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('allows 5 checkout requests a minute, then answers 429', async () => {
    const user = await createUser(testApp.db);
    const address = await createAddress(testApp.db, user.id);
    const headers = await authHeaders(user);
    // Without the key each request is refused with 400, and each one still counts.
    const attempt = () =>
      request(testApp.app.getHttpServer())
        .post('/api/v1/checkout')
        .set(headers)
        .send({ shippingAddressId: address.id });

    for (let count = 0; count < 5; count += 1) await attempt().expect(400);

    await attempt().expect(429);
  });
});
