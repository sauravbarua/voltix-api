import { compare } from 'bcrypt';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { users } from '../../src/database/schema';
import { unique } from '../factories/unique';
import { createUser } from '../factories/user.factory';
import { cookieNamed } from '../helpers/cookies';
import { latestCodeTo, queuedEmailsTo, skipOtpCooldown } from '../helpers/email-queue';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery';
type ErrorBody = { code: string };

// Sign-up and resend are throttled to 5 a minute and verify to 10: this file stays inside that.
describe('sign-up, email verification and resend', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());
  const post = (path: string, body: object) =>
    http().post(`/api/v1/auth${path}`).set('Origin', ORIGIN).send(body);
  const newEmail = () => `${unique('signup')}@example.test`;
  const signUp = (email: string, overrides: object = {}) =>
    post('/sign-up', {
      email,
      password: PASSWORD,
      firstName: 'Camille',
      lastName: 'Martin',
      acceptsTerms: true,
      ...overrides,
    });
  const findUser = async (email: string) =>
    (await testApp.db.select().from(users).where(eq(users.email, email)))[0];

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('creates an unverified account, mails a code, and lets the code verify it exactly once', async () => {
    const email = newEmail();
    const response = await signUp(email.toUpperCase()).expect(202);
    expect(response.body).toEqual({ message: expect.any(String) as string });
    expect(response.headers['set-cookie']).toBeUndefined();

    const row = await findUser(email);
    expect(row).toMatchObject({
      role: 'CUSTOMER',
      firstName: 'Camille',
      lastName: 'Martin',
      emailVerifiedAt: null,
    });
    expect(row.termsAcceptedAt).toBeInstanceOf(Date);
    expect(await compare(PASSWORD, row.passwordHash ?? '')).toBe(true);

    const mails = await queuedEmailsTo(testApp.app, email);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      template: 'EMAIL_VERIFICATION',
      to: email,
      data: { firstName: 'Camille' },
    });
    const code = await latestCodeTo(testApp.app, email);
    expect(code).toMatch(/^\d{6}$/);

    const beforeVerifying = await post('/login', { email, password: PASSWORD }).expect(403);
    expect((beforeVerifying.body as ErrorBody).code).toBe('EMAIL_NOT_VERIFIED');

    const wrong = await post('/verify-email', {
      email,
      code: code === '000000' ? '111111' : '000000',
    }).expect(400);
    expect((wrong.body as ErrorBody).code).toBe('OTP_INVALID');
    await post('/verify-email', { email, code }).expect(204);
    expect((await findUser(email)).emailVerifiedAt).toBeInstanceOf(Date);

    const login = await post('/login', { email, password: PASSWORD }).expect(200);
    cookieNamed(login.headers['set-cookie'], 'access_token');
    const again = await post('/verify-email', { email, code }).expect(400);
    expect((again.body as ErrorBody).code).toBe('OTP_EXPIRED');
  });

  it('answers a verified address exactly like a new one, and changes nothing', async () => {
    const existing = await createUser(testApp.db, { password: PASSWORD });
    const fresh = await signUp(newEmail()).expect(202);
    const taken = await signUp(existing.email, {
      password: 'someone-elses-password',
      firstName: 'Mallory',
    }).expect(202);

    expect(taken.body).toEqual(fresh.body);
    expect(await queuedEmailsTo(testApp.app, existing.email)).toHaveLength(0);
    const row = await findUser(existing.email);
    expect(row.firstName).toBe('Test');
    expect(await compare(PASSWORD, row.passwordHash ?? '')).toBe(true);
  });

  it('hands an unverified address to the newest sign-up, so a squatter loses the account', async () => {
    const email = newEmail();
    await signUp(email, { password: 'squatters-password-1', firstName: 'Mallory' }).expect(202);
    await skipOtpCooldown(testApp.app);
    await signUp(email, { password: 'owners-password-2', firstName: 'Lea' }).expect(202);

    const row = await findUser(email);
    expect(row.firstName).toBe('Lea');
    expect(await compare('owners-password-2', row.passwordHash ?? '')).toBe(true);
    expect(await compare('squatters-password-1', row.passwordHash ?? '')).toBe(false);
    expect(await queuedEmailsTo(testApp.app, email)).toHaveLength(2);

    await post('/verify-email', { email, code: await latestCodeTo(testApp.app, email) }).expect(
      204,
    );
    await post('/login', { email, password: 'squatters-password-1' }).expect(401);
    await post('/login', { email, password: 'owners-password-2' }).expect(200);
  });

  it('resends a code to an unverified address only, behind a 60-second cooldown, and replaces the old code', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD, emailVerified: false });
    const verified = await createUser(testApp.db, { password: PASSWORD });

    await post('/resend-verification', { email: user.email }).expect(202);
    const first = await latestCodeTo(testApp.app, user.email);
    const tooSoon = await post('/resend-verification', { email: user.email }).expect(429);
    expect((tooSoon.body as ErrorBody).code).toBe('TOO_MANY_REQUESTS');

    await skipOtpCooldown(testApp.app);
    await post('/resend-verification', { email: user.email }).expect(202);
    const second = await latestCodeTo(testApp.app, user.email);
    expect(await queuedEmailsTo(testApp.app, user.email)).toHaveLength(2);
    if (second !== first)
      await post('/verify-email', { email: user.email, code: first }).expect(400);
    await post('/verify-email', { email: user.email, code: second }).expect(204);

    // An unknown address and a verified one get the same answer and no mail.
    await post('/resend-verification', { email: newEmail() }).expect(202);
    await post('/resend-verification', { email: verified.email }).expect(202);
    expect(await queuedEmailsTo(testApp.app, verified.email)).toHaveLength(0);
  });

  it('answers OTP_EXPIRED for an address that never asked for a code', async () => {
    const response = await post('/verify-email', { email: newEmail(), code: '123456' }).expect(400);
    expect((response.body as ErrorBody).code).toBe('OTP_EXPIRED');
  });

  it('requires a matching Origin on the new auth routes too', async () => {
    const response = await http()
      .post('/api/v1/auth/verify-email')
      .send({ email: newEmail(), code: '123456' })
      .expect(403);
    expect((response.body as ErrorBody).code).toBe('FORBIDDEN');
  });
});
