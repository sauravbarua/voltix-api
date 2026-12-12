import { JwtService } from '@nestjs/jwt';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { refreshTokens, users } from '../../src/database/schema';
import { JWT_AUDIENCE, JWT_ISSUER, TokenService } from '../../src/modules/auth/token.service';
import {
  hashRefreshToken,
  RefreshTokenService,
} from '../../src/modules/auth/refresh-token.service';
import { createTestUser, authHeaders } from '../helpers/auth';
import { cookieNamed } from '../helpers/cookies';
import { startTestApp, type TestApp } from '../helpers/test-app';
import { testConfig } from '../helpers/test-config';

const ORIGIN = 'http://localhost:3000';
type ErrorBody = { code: string };

// Refresh sessions are minted through the service, not through /auth/login, to stay inside the login throttle.
describe('sessions: /me, refresh, logout', () => {
  let testApp: TestApp;
  let refreshService: RefreshTokenService;
  let tokenService: TokenService;
  const http = () => request(testApp.app.getHttpServer());
  const refresh = (token: string, origin: string | null = ORIGIN) => {
    const call = http().post('/api/v1/auth/refresh').set('Cookie', `refresh_token=${token}`);
    return origin ? call.set('Origin', origin) : call;
  };
  const stored = async (token: string) =>
    (
      await testApp.db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hashRefreshToken(token)))
    )[0];

  beforeAll(async () => {
    testApp = await startTestApp();
    refreshService = testApp.app.get(RefreshTokenService, { strict: false });
    tokenService = testApp.app.get(TokenService, { strict: false });
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  describe('GET /me', () => {
    it('answers 401 UNAUTHORIZED with no credentials or with a garbage token', async () => {
      const none = await http().get('/api/v1/me').expect(401);
      expect((none.body as ErrorBody).code).toBe('UNAUTHORIZED');
      await http().get('/api/v1/me').set('Authorization', 'Bearer garbage').expect(401);
    });

    it('accepts a Bearer token and an access_token cookie', async () => {
      const user = await createTestUser(testApp.db);
      const headers = await authHeaders(user);
      const viaBearer = await http().get('/api/v1/me').set(headers).expect(200);
      expect((viaBearer.body as { user: { id: string } }).user.id).toBe(user.id);

      const token = headers.Authorization.slice('Bearer '.length);
      await http().get('/api/v1/me').set('Cookie', `access_token=${token}`).expect(200);
    });

    it('answers 401 TOKEN_EXPIRED for an expired token', async () => {
      const user = await createTestUser(testApp.db);
      const config = testConfig();
      const token = await new JwtService().signAsync(
        { role: user.role },
        {
          secret: config.jwtAccessSecret,
          algorithm: 'HS256',
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
          subject: user.id,
          expiresIn: -5,
        },
      );
      const response = await http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect((response.body as ErrorBody).code).toBe('TOKEN_EXPIRED');
    });

    it('answers 401 for a valid token whose user no longer exists', async () => {
      const user = await createTestUser(testApp.db);
      const headers = await authHeaders(user);
      await testApp.db.delete(users).where(eq(users.id, user.id));
      await http().get('/api/v1/me').set(headers).expect(401);
    });

    it('takes the role from the database, not from the token', async () => {
      const user = await createTestUser(testApp.db, 'CUSTOMER');
      const forgedAdmin = await tokenService.signAccess({ id: user.id, role: 'ADMIN' });
      const response = await http()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${forgedAdmin}`)
        .expect(200);
      expect((response.body as { user: { role: string } }).user.role).toBe('CUSTOMER');
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates: new cookies, the old token is revoked, same family', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      const response = await refresh(first.token).expect(200);

      const next = cookieNamed(response.headers['set-cookie'], 'refresh_token').value;
      expect(next).not.toBe(first.token);
      expect(cookieNamed(response.headers['set-cookie'], 'access_token').value).toBeTruthy();
      expect((await stored(first.token)).revokedAt).not.toBeNull();
      expect((await stored(next)).revokedAt).toBeNull();
      expect((await stored(next)).familyId).toBe(first.familyId);
      expect((response.body as { user: { id: string } }).user.id).toBe(user.id);
    });

    it('answers 401 TOKEN_ROTATED, without revoking the family, when the old token comes back at once', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      const rotated = await refresh(first.token).expect(200);
      const next = cookieNamed(rotated.headers['set-cookie'], 'refresh_token').value;

      const again = await refresh(first.token).expect(401);
      expect((again.body as ErrorBody).code).toBe('TOKEN_ROTATED');
      expect((await stored(next)).revokedAt).toBeNull();
      await refresh(next).expect(200); // the newest token still works
    });

    it('revokes the whole family when a token rotated more than 10 seconds ago is replayed', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      const rotated = await refresh(first.token).expect(200);
      const next = cookieNamed(rotated.headers['set-cookie'], 'refresh_token').value;

      await testApp.db
        .update(refreshTokens)
        .set({ revokedAt: sql`now() - interval '11 seconds'` })
        .where(eq(refreshTokens.tokenHash, hashRefreshToken(first.token)));

      const replay = await refresh(first.token).expect(401);
      expect((replay.body as ErrorBody).code).toBe('UNAUTHORIZED');
      expect((await stored(next)).revokedAt).not.toBeNull();
      await refresh(next).expect(401); // the thief and the owner are both out
    });

    it('answers 401 TOKEN_EXPIRED for an expired token, 401 UNAUTHORIZED for an unknown or missing one', async () => {
      const user = await createTestUser(testApp.db);
      const old = await refreshService.issue(user.id);
      await testApp.db
        .update(refreshTokens)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(refreshTokens.tokenHash, hashRefreshToken(old.token)));

      expect(((await refresh(old.token).expect(401)).body as ErrorBody).code).toBe('TOKEN_EXPIRED');
      expect(((await refresh('x'.repeat(43)).expect(401)).body as ErrorBody).code).toBe(
        'UNAUTHORIZED',
      );
      await http().post('/api/v1/auth/refresh').set('Origin', ORIGIN).expect(401);
    });

    it('lets exactly one of 10 simultaneous refreshes win', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      const responses = await Promise.all(Array.from({ length: 10 }, () => refresh(first.token)));

      const statuses = responses.map((response) => response.status);
      expect(statuses.filter((status) => status === 200)).toHaveLength(1);
      const losers = responses.filter((response) => response.status !== 200);
      expect(
        losers.every(
          (response) =>
            response.status === 401 && (response.body as ErrorBody).code === 'TOKEN_ROTATED',
        ),
      ).toBe(true);
    });

    it('rejects a missing or foreign Origin with 403 FORBIDDEN', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      for (const origin of [null, 'https://evil.test']) {
        expect(((await refresh(first.token, origin).expect(403)).body as ErrorBody).code).toBe(
          'FORBIDDEN',
        );
      }
      expect((await stored(first.token)).revokedAt).toBeNull(); // nothing was consumed
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the family, clears both cookies and answers 204; the refresh token is dead afterwards', async () => {
      const user = await createTestUser(testApp.db);
      const first = await refreshService.issue(user.id);
      const rotated = await refresh(first.token).expect(200);
      const second = cookieNamed(rotated.headers['set-cookie'], 'refresh_token').value;

      const response = await http()
        .post('/api/v1/auth/logout')
        .set('Origin', ORIGIN)
        .set('Cookie', `refresh_token=${second}`)
        .expect(204);

      const cleared = [
        cookieNamed(response.headers['set-cookie'], 'access_token'),
        cookieNamed(response.headers['set-cookie'], 'refresh_token'),
      ];
      expect(cleared.every((cookie) => cookie.value === '' && 'expires' in cookie.attributes)).toBe(
        true,
      );
      expect((await stored(second)).revokedAt).not.toBeNull();
      await refresh(second).expect(401);
    });

    it('is idempotent without a cookie, and checks the Origin', async () => {
      await http().post('/api/v1/auth/logout').set('Origin', ORIGIN).expect(204);
      await http().post('/api/v1/auth/logout').expect(403);
    });
  });
});
