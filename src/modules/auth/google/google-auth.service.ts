import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { z } from 'zod';
import { AppError } from '../../../common/errors/app-error';
import type { Database } from '../../../database/database.type';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { type UserRow, UsersService } from '../../users/users.service';
import { AuthService, type Session } from '../auth.service';
import { RefreshTokenService } from '../refresh-token.service';
import { GoogleIdentity, type GoogleProfile } from './google-identity';

const STATE_TTL_SECONDS = 10 * 60;
const stateKey = (state: string): string => `oauth:state:${state}`;

const storedStateSchema = z.object({ codeVerifier: z.string().min(1), acceptsTerms: z.boolean() });

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const sessionExpired = () =>
  new AppError('UNAUTHORIZED', 401, 'The Google sign-in expired, start again');
const notAllowed = (message: string) => new AppError('GOOGLE_NOT_ALLOWED', 403, message);

/**
 * Authorization-code flow with PKCE, split in two calls. The web app owns the redirect page:
 * Google sends the browser there, and the page passes `code` and `state` on to the API.
 */
@Injectable()
export class GoogleAuthService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly redis: RedisService,
    private readonly identity: GoogleIdentity,
    private readonly users: UsersService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly auth: AuthService,
  ) {}

  /** `state` goes into a cookie too, so only the browser that started the flow can finish it. */
  async start(acceptsTerms: boolean): Promise<{ state: string; url: string }> {
    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    await this.redis.client.set(
      stateKey(state),
      JSON.stringify({ codeVerifier, acceptsTerms }),
      'EX',
      STATE_TTL_SECONDS,
    );
    return { state, url: this.identity.authorizationUrl(state, codeChallenge) };
  }

  async callback(input: {
    code: string;
    state: string;
    stateCookie: string | undefined;
  }): Promise<Session> {
    // Checked before the state is read, or anyone could use up somebody else's state.
    if (!input.stateCookie || !sameValue(input.stateCookie, input.state)) throw sessionExpired();
    // One read that also deletes: a state works once.
    const stored = await this.redis.client.getdel(stateKey(input.state));
    const parsed = storedStateSchema.safeParse(stored ? JSON.parse(stored) : null);
    if (!parsed.success) throw sessionExpired();

    const profile = await this.identity.exchange(input.code, parsed.data.codeVerifier);
    return this.auth.startSession(await this.resolveUser(profile, parsed.data.acceptsTerms));
  }

  private async resolveUser(profile: GoogleProfile, acceptsTerms: boolean): Promise<UserRow> {
    if (!profile.emailVerified) throw notAllowed('Google has not verified this email address');

    const known = await this.users.findByGoogleId(profile.subject);
    if (known) return this.customerOnly(known);

    const sameEmail = await this.users.findByEmail(profile.email);
    if (sameEmail) return this.linkTo(this.customerOnly(sameEmail), profile.subject);

    if (!acceptsTerms) {
      throw new AppError('VALIDATION_ERROR', 400, 'The terms must be accepted', [
        { path: 'acceptsTerms', message: 'The terms must be accepted' },
      ]);
    }
    const now = new Date();
    const created = await this.users.create({
      email: profile.email,
      googleId: profile.subject,
      passwordHash: null,
      firstName: profile.givenName ?? profile.email.split('@')[0],
      lastName: profile.familyName ?? '',
      emailVerifiedAt: now,
      termsAcceptedAt: now,
    });
    // Lost a race with another sign-in of the same person: the row exists now, so link to it.
    return created ?? this.resolveUser(profile, acceptsTerms);
  }

  // The admin signs in with the password only.
  private customerOnly(user: UserRow): UserRow {
    if (user.role !== 'CUSTOMER') throw notAllowed('This account cannot use Google sign-in');
    return user;
  }

  private async linkTo(user: UserRow, googleId: string): Promise<UserRow> {
    if (user.googleId) throw notAllowed('This email is linked to another Google account');
    const linked = await this.db.transaction(async (tx) => {
      const row = await this.users.linkGoogle(user.id, googleId, tx);
      // The account may have been registered by someone who never proved the address: end their sessions.
      if (row && !user.emailVerifiedAt) await this.refreshTokens.revokeAllOf(user.id, tx);
      return row;
    });
    if (!linked) throw notAllowed('This email is linked to another Google account');
    return linked;
  }
}
