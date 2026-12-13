import { createHash } from 'node:crypto';
import request from 'supertest';
import { RedisService } from '../../src/infrastructure/redis/redis.service';
import { cookieNamed, parseSetCookies } from '../helpers/cookies';
import { FakeGoogleIdentity, googleProfile } from '../helpers/fake-google';
import { callbackGoogle, signInWithGoogle, startGoogleFlow } from '../helpers/google-flow';
import { GoogleIdentity } from '../../src/modules/auth/google/google-identity';
import { startTestApp, type TestApp } from '../helpers/test-app';
import { unique } from '../factories/unique';

type ErrorBody = { code: string };

// Start and callback are throttled to 10 a minute each: this file stays under that.
describe('Google sign-in: state, PKCE and failures', () => {
  let testApp: TestApp;
  const google = new FakeGoogleIdentity();
  const redisKeys = () => testApp.app.get(RedisService, { strict: false }).client;

  beforeAll(async () => {
    testApp = await startTestApp((builder) =>
      builder.overrideProvider(GoogleIdentity).useValue(google),
    );
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('starts with a random state and a PKCE challenge, kept in Redis for ten minutes and in a cookie', async () => {
    const flow = await startGoogleFlow(testApp.app, true);
    const url = new URL((flow.response.body as { url: string }).url);

    expect(flow.state).toMatch(/^[\w-]{43}$/); // 32 random bytes, base64url
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    const cookie = cookieNamed(flow.response.headers['set-cookie'], 'oauth_state');
    expect(cookie.value).toBe(flow.state);
    expect(cookie.attributes).toMatchObject({
      httponly: true,
      samesite: 'Lax',
      path: '/api/v1/auth',
      'max-age': '600',
    });

    const stored = JSON.parse((await redisKeys().get(`oauth:state:${flow.state}`)) ?? 'null') as {
      codeVerifier: string;
      acceptsTerms: boolean;
    };
    expect(stored.acceptsTerms).toBe(true);
    expect(createHash('sha256').update(stored.codeVerifier).digest('base64url')).toBe(
      flow.challenge,
    );
    expect(await redisKeys().ttl(`oauth:state:${flow.state}`)).toBeGreaterThan(590);
  });

  it('answers 401 without the state cookie or with another browser’s, and does not use up the real state', async () => {
    const victim = await startGoogleFlow(testApp.app, true);
    const profile = googleProfile();
    const code = unique('google-code');
    google.approve(code, victim.challenge, profile);

    const noCookie = await callbackGoogle(testApp.app, { code, state: victim.state }).expect(401);
    const attacker = await callbackGoogle(
      testApp.app,
      { code, state: victim.state },
      'attackers-own-cookie',
    ).expect(401);
    expect((noCookie.body as ErrorBody).code).toBe('UNAUTHORIZED');
    expect((attacker.body as ErrorBody).code).toBe('UNAUTHORIZED');
    expect(attacker.headers['set-cookie']).toBeUndefined();

    // The victim, with the right cookie, can still finish.
    await callbackGoogle(testApp.app, { code, state: victim.state }, victim.stateCookie).expect(
      200,
    );
  });

  it('works once: a replayed callback and an expired or unknown state answer 401', async () => {
    const flow = await startGoogleFlow(testApp.app, true);
    const code = unique('google-code');
    google.approve(code, flow.challenge, googleProfile());
    await callbackGoogle(testApp.app, { code, state: flow.state }, flow.stateCookie).expect(200);
    await callbackGoogle(testApp.app, { code, state: flow.state }, flow.stateCookie).expect(401);

    const expired = await startGoogleFlow(testApp.app, true);
    await redisKeys().del(`oauth:state:${expired.state}`);
    await callbackGoogle(
      testApp.app,
      { code: 'x', state: expired.state },
      expired.stateCookie,
    ).expect(401);
  });

  it('refuses a Google email that Google has not verified, and creates nothing', async () => {
    const response = await signInWithGoogle(
      testApp.app,
      google,
      googleProfile({ emailVerified: false }),
      403,
      true,
    );

    expect((response.body as ErrorBody).code).toBe('GOOGLE_NOT_ALLOWED');
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('answers 401 when Google rejects the exchange, and sets no session cookie', async () => {
    const flow = await startGoogleFlow(testApp.app);
    const response = await callbackGoogle(
      testApp.app,
      { code: 'never-approved', state: flow.state },
      flow.stateCookie,
    ).expect(401);

    expect((response.body as ErrorBody).code).toBe('UNAUTHORIZED');
    expect(
      parseSetCookies(response.headers['set-cookie']).some(
        (cookie) => cookie.name === 'access_token',
      ),
    ).toBe(false);
  });

  it('requires the web app’s Origin on both routes', async () => {
    const http = () => request(testApp.app.getHttpServer());
    await http().post('/api/v1/auth/google/start').send({}).expect(403);
    await http()
      .post('/api/v1/auth/google/callback')
      .set('Origin', 'https://evil.test')
      .send({ code: 'x', state: 'y' })
      .expect(403);
  });
});
