import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import { fitsBcrypt, MIN_PASSWORD_LENGTH } from '../../common/password-rules';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';

@Injectable()
export class PasswordService {
  // A real hash to compare against when the email is unknown, so both paths cost the same.
  private readonly dummyHash: Promise<string>;

  constructor(private readonly config: AppConfig) {
    this.dummyHash = hash(randomBytes(16).toString('hex'), config.bcryptCost);
  }

  /** Rejects a password that is too short or longer than bcrypt reads (72 bytes). */
  async hash(password: string): Promise<string> {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw this.invalid(`Must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    if (!fitsBcrypt(password)) throw this.invalid('Must be at most 72 bytes');
    return hash(password, this.config.bcryptCost);
  }

  verify(password: string, passwordHash: string): Promise<boolean> {
    return compare(password, passwordHash);
  }

  /** Spends the time of a real check for an account that does not exist. Always false. */
  async verifyUnknownAccount(password: string): Promise<false> {
    await compare(password, await this.dummyHash);
    return false;
  }

  private invalid(message: string): AppError {
    return new AppError('VALIDATION_ERROR', 400, 'Invalid password', [
      { path: 'password', message },
    ]);
  }
}
