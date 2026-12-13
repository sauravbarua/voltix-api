import { eq } from 'drizzle-orm';
import request from 'supertest';
import { refreshTokens, users } from '../../src/database/schema';
import { RefreshTokenService } from '../../src/modules/auth/refresh-token.service';
import { createUser } from '../factories/user.factory';
import { unique } from '../factories/unique';
import { latestCodeTo, queuedEmailsTo } from '../helpers/email-queue';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
const OLD_PASSWORD = 'the-old-password-1';
const NEW_PASSWORD = 'the-new-password-2';
type ErrorBody = { code: string };

// Forgot is throttled to 5 a minute, reset to 10 and login to 10: this file stays inside that.
describe('forgot and reset password', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());
  const post = (path: string, body: object) =>
    http().post(`/api/v1/auth${path}`).set('Origin', ORIGIN).send(body);
  const forgot = (email: string) => post('/forgot-password', { email });
  const reset = (email: string, code: string, newPassword = NEW_PASSWORD) =>
    post('/reset-password', { email, code, newPassword });

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('answers an unknown address like a known one, and mails only the known one', async () => {
    const user = await createUser(testApp.db, { password: OLD_PASSWORD });
    const unknown = `${unique('nobody')}@example.test`;

    const known = await forgot(user.email).expect(202);
    const nobody = await forgot(unknown).expect(202);

    expect(nobody.body).toEqual(known.body);
    const [mail] = await queuedEmailsTo(testApp.app, user.email);
    expect(mail).toMatchObject({
      template: 'PASSWORD_RESET',
      to: user.email,
      data: { firstName: 'Test' },
    });
    expect(await queuedEmailsTo(testApp.app, unknown)).toHaveLength(0);
  });

  it('sets the new password, ends every session, and consumes the code', async () => {
    const user = await createUser(testApp.db, { password: OLD_PASSWORD });
    const sessions = testApp.app.get(RefreshTokenService, { strict: false });
    const staleSession = await sessions.issue(user.id);
    await forgot(user.email).expect(202);
    const code = await latestCodeTo(testApp.app, user.email);

    const wrong = await reset(user.email, code === '000000' ? '111111' : '000000').expect(400);
    expect((wrong.body as ErrorBody).code).toBe('OTP_INVALID');
    await reset(user.email, code).expect(204);

    await post('/login', { email: user.email, password: OLD_PASSWORD }).expect(401);
    await post('/login', { email: user.email, password: NEW_PASSWORD }).expect(200);
    const refresh = await http()
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `refresh_token=${staleSession.token}`);
    expect(refresh.status).toBe(401);
    const live = await testApp.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.userId, user.id));
    // The session minted by the new login is the only one left alive.
    expect(live.filter((token) => token.revokedAt === null)).toHaveLength(1);

    const again = await reset(user.email, code).expect(400);
    expect((again.body as ErrorBody).code).toBe('OTP_EXPIRED');
  });

  it('lets an account without a password (Google only) choose one', async () => {
    const user = await createUser(testApp.db, { password: OLD_PASSWORD });
    await testApp.db
      .update(users)
      .set({ passwordHash: null, googleId: unique('google-sub') })
      .where(eq(users.id, user.id));

    await post('/login', { email: user.email, password: OLD_PASSWORD }).expect(401);
    await forgot(user.email).expect(202);
    await reset(user.email, await latestCodeTo(testApp.app, user.email)).expect(204);
    await post('/login', { email: user.email, password: NEW_PASSWORD }).expect(200);
  });

  it('counts a reset as proof of the mailbox: an unverified account becomes verified', async () => {
    const user = await createUser(testApp.db, { password: OLD_PASSWORD, emailVerified: false });
    await forgot(user.email).expect(202);
    await reset(user.email, await latestCodeTo(testApp.app, user.email)).expect(204);

    await post('/login', { email: user.email, password: NEW_PASSWORD }).expect(200);
  });

  it('answers OTP_EXPIRED when no code was asked for, known address or not', async () => {
    const user = await createUser(testApp.db, { password: OLD_PASSWORD });
    for (const email of [user.email, `${unique('nobody')}@example.test`]) {
      const response = await reset(email, '123456').expect(400);
      expect((response.body as ErrorBody).code).toBe('OTP_EXPIRED');
    }
  });
});
