import { eq } from 'drizzle-orm';
import request from 'supertest';
import { refreshTokens, users } from '../../src/database/schema';
import { GoogleIdentity } from '../../src/modules/auth/google/google-identity';
import {
  hashRefreshToken,
  RefreshTokenService,
} from '../../src/modules/auth/refresh-token.service';
import { createUser } from '../factories/user.factory';
import { cookieNamed } from '../helpers/cookies';
import { FakeGoogleIdentity, googleProfile } from '../helpers/fake-google';
import { signInWithGoogle } from '../helpers/google-flow';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
type ErrorBody = { code: string };
type UserBody = {
  user: { id: string; email: string; role: string; firstName: string; lastName: string };
};

// Start and callback are throttled to 10 a minute each: this file makes nine sign-ins.
describe('Google sign-in: accounts', () => {
  let testApp: TestApp;
  const google = new FakeGoogleIdentity();
  const http = () => request(testApp.app.getHttpServer());
  const findUser = async (email: string) =>
    (await testApp.db.select().from(users).where(eq(users.email, email)))[0];

  const signIn = (
    profile: Parameters<typeof signInWithGoogle>[2],
    status: number,
    acceptsTerms?: boolean,
  ) => signInWithGoogle(testApp.app, google, profile, status, acceptsTerms);

  beforeAll(async () => {
    testApp = await startTestApp((builder) =>
      builder.overrideProvider(GoogleIdentity).useValue(google),
    );
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('creates a verified customer without a password, and starts a session', async () => {
    const profile = googleProfile({ givenName: 'Camille', familyName: 'Martin' });
    const response = await signIn(profile, 200, true);

    expect((response.body as UserBody).user).toMatchObject({
      email: profile.email,
      role: 'CUSTOMER',
      firstName: 'Camille',
      lastName: 'Martin',
    });
    const cookies = response.headers['set-cookie'];
    expect(cookieNamed(cookies, 'access_token').attributes).toMatchObject({
      httponly: true,
      samesite: 'Lax',
    });
    expect(cookieNamed(cookies, 'refresh_token').attributes).toMatchObject({
      path: '/api/v1/auth',
    });
    expect(cookieNamed(cookies, 'oauth_state').value).toBe(''); // cleared

    const row = await findUser(profile.email);
    expect(row).toMatchObject({ googleId: profile.subject, passwordHash: null, role: 'CUSTOMER' });
    expect(row.emailVerifiedAt).toBeInstanceOf(Date);
    expect(row.termsAcceptedAt).toBeInstanceOf(Date);
  });

  it('signs a known Google account in again, by its Google id, even without the terms flag', async () => {
    const profile = googleProfile();
    const first = await signIn(profile, 200, true);
    const second = await signIn(profile, 200);

    expect((second.body as UserBody).user.id).toBe((first.body as UserBody).user.id);
    expect(
      await testApp.db.select().from(users).where(eq(users.googleId, profile.subject)),
    ).toHaveLength(1);
  });

  it('refuses to create an account when the terms were not accepted', async () => {
    const profile = googleProfile();
    const response = await signIn(profile, 400);

    expect((response.body as ErrorBody).code).toBe('VALIDATION_ERROR');
    expect(await findUser(profile.email)).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('links a verified password account and keeps its password', async () => {
    const existing = await createUser(testApp.db, { password: 'the-old-password-1' });
    const profile = googleProfile({ email: existing.email });
    const response = await signIn(profile, 200);

    expect((response.body as UserBody).user.id).toBe(existing.id);
    const row = await findUser(existing.email);
    expect(row.googleId).toBe(profile.subject);
    expect(row.passwordHash).toBe(existing.passwordHash);
  });

  it('links an unverified account but drops its password and ends its sessions', async () => {
    const squatted = await createUser(testApp.db, {
      password: 'squatters-password-1',
      emailVerified: false,
    });
    const squatterSession = await testApp.app
      .get(RefreshTokenService, { strict: false })
      .issue(squatted.id);
    const profile = googleProfile({ email: squatted.email });
    const response = await signIn(profile, 200);

    expect((response.body as UserBody).user.id).toBe(squatted.id);
    const row = await findUser(squatted.email);
    expect(row).toMatchObject({ googleId: profile.subject, passwordHash: null });
    expect(row.emailVerifiedAt).toBeInstanceOf(Date);
    const [squatterToken] = await testApp.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashRefreshToken(squatterSession.token)));
    expect(squatterToken.revokedAt).toBeInstanceOf(Date);
    await http()
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: squatted.email, password: 'squatters-password-1' })
      .expect(401);
  });

  it('keeps the admin on the password: Google sign-in answers 403 GOOGLE_NOT_ALLOWED', async () => {
    const admin = await createUser(testApp.db, { role: 'ADMIN', password: 'the-admin-password-1' });
    const response = await signIn(googleProfile({ email: admin.email }), 403, true);

    expect((response.body as ErrorBody).code).toBe('GOOGLE_NOT_ALLOWED');
    expect((await findUser(admin.email)).googleId).toBeNull();
  });

  it('refuses an email that is already linked to a different Google account', async () => {
    const owner = googleProfile();
    await signIn(owner, 200, true);

    const response = await signIn(googleProfile({ email: owner.email }), 403, true);
    expect((response.body as ErrorBody).code).toBe('GOOGLE_NOT_ALLOWED');
    expect((await findUser(owner.email)).googleId).toBe(owner.subject);
  });
});
