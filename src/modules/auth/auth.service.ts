import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { toAuthUser } from '../users/to-auth-user';
import { type UserRow, UsersService } from '../users/users.service';
import { PasswordService } from './password.service';
import { RefreshTokenService } from './refresh-token.service';
import { TokenService } from './token.service';

export interface Session {
  user: AuthUser;
  accessToken: string;
  /** The refresh token value for the cookie. */
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly refreshTokens: RefreshTokenService,
  ) {}

  /** `email` is already lower-cased by the request schema. */
  async login(email: string, password: string): Promise<Session> {
    const row = await this.users.findByEmail(email);
    // An account without a password (Google only) costs the same as an unknown email.
    const passwordMatches = row?.passwordHash
      ? await this.passwords.verify(password, row.passwordHash)
      : await this.passwords.verifyUnknownAccount(password);
    // One answer for "no such email" and "wrong password".
    if (!row || !passwordMatches)
      throw new AppError('UNAUTHORIZED', 401, 'Invalid email or password');
    // Only after the password is right, so the response cannot be used to find out who is registered.
    if (!row.emailVerifiedAt)
      throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Email address not verified');

    return this.startSession(row);
  }

  /** A new family of refresh tokens, for any way of proving who the user is (password, Google). */
  async startSession(row: UserRow): Promise<Session> {
    const user = toAuthUser(row);
    const refresh = await this.refreshTokens.issue(user.id);
    return { user, accessToken: await this.tokens.signAccess(user), refreshToken: refresh.token };
  }

  async refresh(presentedRefreshToken: string): Promise<Session> {
    const refresh = await this.refreshTokens.rotate(presentedRefreshToken);
    const row = await this.users.findById(refresh.userId);
    if (!row) throw new AppError('UNAUTHORIZED', 401, 'Invalid refresh token');

    const user = toAuthUser(row);
    return { user, accessToken: await this.tokens.signAccess(user), refreshToken: refresh.token };
  }

  async logout(presentedRefreshToken: string | undefined): Promise<void> {
    if (presentedRefreshToken) await this.refreshTokens.revokeFamilyOf(presentedRefreshToken);
  }
}
