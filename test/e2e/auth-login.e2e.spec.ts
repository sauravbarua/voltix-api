import request from 'supertest';
import { createUser } from '../factories/user.factory';
import { cookieNamed } from '../helpers/cookies';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery';

// Login is throttled to 10 a minute, and this file shares one budget: keep it at 9 calls.
describe('POST /auth/login', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());
  const login = (body: object, origin: string | null = ORIGIN) => {
    const call = http().post('/api/v1/auth/login').send(body);
    return origin ? call.set('Origin', origin) : call;
  };

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('logs in: user in the body, tokens only in httpOnly cookies', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const response = await login({ email: user.email.toUpperCase(), password: PASSWORD }).expect(
      200,
    );

    expect(response.body).toEqual({
      user: {
        id: user.id,
        email: user.email,
        role: 'CUSTOMER',
        firstName: 'Test',
        lastName: 'Customer',
        phone: null,
      },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/token|hash/i);

    const access = cookieNamed(response.headers['set-cookie'], 'access_token');
    const refresh = cookieNamed(response.headers['set-cookie'], 'refresh_token');
    expect(access.attributes).toMatchObject({ httponly: true, samesite: 'Lax', path: '/' });
    expect(access.attributes.secure).toBeUndefined(); // test is not production
    expect(refresh.attributes).toMatchObject({
      httponly: true,
      samesite: 'Lax',
      path: '/api/v1/auth',
    });
    expect(refresh.value).toMatch(/^[\w-]{43}$/); // 32 random bytes, base64url
  });

  it('answers a wrong password and an unknown email identically', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const wrongPassword = await login({ email: user.email, password: 'not-the-password' }).expect(
      401,
    );
    const unknownEmail = await login({ email: 'nobody@example.test', password: PASSWORD }).expect(
      401,
    );

    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect((wrongPassword.body as { code: string }).code).toBe('UNAUTHORIZED');
  });

  it('refuses an unverified email only after the password is right', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD, emailVerified: false });

    const wrong = await login({ email: user.email, password: 'not-the-password' }).expect(401);
    expect((wrong.body as { code: string }).code).toBe('UNAUTHORIZED');

    const right = await login({ email: user.email, password: PASSWORD }).expect(403);
    expect((right.body as { code: string }).code).toBe('EMAIL_NOT_VERIFIED');
    expect(right.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a missing or a foreign Origin with 403 FORBIDDEN, before looking at the credentials', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    for (const origin of [null, 'https://evil.test']) {
      const response = await login({ email: user.email, password: PASSWORD }, origin).expect(403);
      expect((response.body as { code: string }).code).toBe('FORBIDDEN');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('returns 400 for a malformed email and for a password over 72 bytes', async () => {
    await login({ email: 'not-an-email', password: PASSWORD }).expect(400);
    await login({ email: 'a@example.test', password: 'a'.repeat(73) }).expect(400);
  });
});
