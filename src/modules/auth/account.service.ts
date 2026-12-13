import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { EmailQueue } from '../../infrastructure/mail/email.queue';
import { type UserRow, UsersService } from '../users/users.service';
import { OtpService, type OtpPurpose } from './otp.service';
import { PasswordService } from './password.service';
import { RefreshTokenService } from './refresh-token.service';

export interface SignUpInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

/**
 * Sign-up, email verification and password reset. Every endpoint that sends a code behaves
 * the same for an address that has an account and for one that has none: the code is issued
 * first (so the cooldown and the daily cap apply to any address), and only then is a mail
 * sent, if an account can use it. The caller gets no hint either way.
 */
@Injectable()
export class AccountService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly otp: OtpService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly emailQueue: EmailQueue,
  ) {}

  async signUp(input: SignUpInput): Promise<void> {
    // Hashed on every path: a verified address costs the same time as a new one.
    const passwordHash = await this.passwords.hash(input.password);
    const code = await this.otp.issue('EMAIL_VERIFICATION', input.email);

    const values = {
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      termsAcceptedAt: new Date(),
    };
    const created = await this.users.create({ email: input.email, ...values });
    // An address that is registered but unverified is handed to the newest sign-up.
    const account = created ?? (await this.users.replaceUnverified(input.email, values));
    // Already verified: nothing changes, nothing is sent, and the response is the same.
    if (account) await this.sendCode('EMAIL_VERIFICATION', account, code);
  }

  async verifyEmail(email: string, code: string): Promise<void> {
    await this.otp.verify('EMAIL_VERIFICATION', email, code);
    await this.users.markEmailVerified(email);
  }

  async resendVerification(email: string): Promise<void> {
    const code = await this.otp.issue('EMAIL_VERIFICATION', email);
    const user = await this.users.findByEmail(email);
    if (user && !user.emailVerifiedAt) await this.sendCode('EMAIL_VERIFICATION', user, code);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const code = await this.otp.issue('PASSWORD_RESET', email);
    const user = await this.users.findByEmail(email);
    if (user) await this.sendCode('PASSWORD_RESET', user, code);
  }

  /** Also lets a Google-only account choose a password. Every session of the user ends. */
  async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
    await this.otp.verify('PASSWORD_RESET', email, code);
    const user = await this.users.findByEmail(email);
    // Same answer as a wrong code: nobody learns whether the address has an account.
    if (!user) throw new AppError('OTP_INVALID', 400, 'Invalid code');

    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      await this.users.setPassword(user.id, passwordHash, tx);
      await this.refreshTokens.revokeAllOf(user.id, tx);
    });
  }

  // Called after the database work, never inside a transaction.
  private sendCode(template: OtpPurpose, user: UserRow, code: string): Promise<void> {
    return this.emailQueue.enqueue({
      template,
      to: user.email,
      data: { firstName: user.firstName, code },
    });
  }
}
