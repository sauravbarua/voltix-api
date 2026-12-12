import request from 'supertest';
import { startTestApp, type TestApp } from '../helpers/test-app';

describe('login throttle', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('allows 10 logins a minute, well under the global 100, then answers 429', async () => {
    const attempt = () =>
      request(testApp.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:3000')
        .send({ email: 'not-an-email', password: 'x' }); // fails validation: cheap, no bcrypt

    for (let i = 0; i < 10; i += 1) await attempt().expect(400);
    const blocked = await attempt().expect(429);
    expect((blocked.body as { code: string }).code).toBe('TOO_MANY_REQUESTS');
  });
});
