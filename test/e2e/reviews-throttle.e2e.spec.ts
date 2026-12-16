import request from 'supertest';
import { createUser } from '../factories';
import { authHeaders } from '../helpers/auth';
import { createReviewableProduct } from '../helpers/review-fixtures';
import { startTestApp, type TestApp } from '../helpers/test-app';

describe('review creation throttle', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('allows 5 review requests a minute, then answers 429', async () => {
    const product = await createReviewableProduct(testApp.db);
    const user = await createUser(testApp.db);
    const headers = await authHeaders(user);
    // An invalid body is refused with 400, and each request still counts.
    const attempt = () =>
      request(testApp.app.getHttpServer())
        .post(`/api/v1/products/${product.slug}/reviews`)
        .set(headers)
        .send({});

    for (let count = 0; count < 5; count += 1) await attempt().expect(400);

    await attempt().expect(429);
  });
});
