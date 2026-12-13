import { createHmac, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import { OTP_VALIDITY_MINUTES } from '../../infrastructure/mail/email-job';
import { RedisService } from '../../infrastructure/redis/redis.service';

export type OtpPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

const OTP_TTL_SECONDS = OTP_VALIDITY_MINUTES * 60;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_WRONG_ATTEMPTS = 5;
const DAILY_SEND_CAP = 10;
const ONE_DAY_SECONDS = 24 * 60 * 60;

// KEYS: code, cooldown, send counter. ARGV: code hash, code ttl, cooldown, daily cap, counter ttl.
// One script, so two requests cannot both pass the cooldown check.
const ISSUE_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 'COOLDOWN' end
local sends = redis.call('INCR', KEYS[3])
if sends == 1 then redis.call('EXPIRE', KEYS[3], ARGV[5]) end
if sends > tonumber(ARGV[4]) then return 'LIMIT' end
redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'hash', ARGV[1], 'attempts', 0)
redis.call('EXPIRE', KEYS[1], ARGV[2])
return 'OK'
`;

// KEYS: code. ARGV: code hash, max wrong attempts. Checking and consuming happen in one step,
// so of several parallel requests with the right code exactly one gets 'OK'.
const VERIFY_SCRIPT = `
local stored = redis.call('HGET', KEYS[1], 'hash')
if not stored then return 'EXPIRED' end
if stored == ARGV[1] then
  redis.call('DEL', KEYS[1])
  return 'OK'
end
local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
if attempts >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]) end
return 'INVALID'
`;

/**
 * One-time codes in Redis. Neither the email nor the code is stored in clear: the keys and the
 * stored value are HMACs, so a Redis dump alone does not give a usable code.
 * Nothing here looks at the users table, so every address behaves the same.
 */
@Injectable()
export class OtpService {
  constructor(
    private readonly redis: RedisService,
    private readonly config: AppConfig,
  ) {}

  /** Stores a new code and returns it for the email. Throws 429 during the cooldown or past the daily cap. */
  async issue(purpose: OtpPurpose, email: string): Promise<string> {
    const subject = this.subject(purpose, email);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const result = await this.redis.client.eval(
      ISSUE_SCRIPT,
      3,
      `otp:${subject}`,
      `otp:cooldown:${subject}`,
      `otp:sends:${subject}`,
      this.hashCode(subject, code),
      OTP_TTL_SECONDS,
      RESEND_COOLDOWN_SECONDS,
      DAILY_SEND_CAP,
      ONE_DAY_SECONDS,
    );
    if (result === 'OK') return code;
    const message =
      result === 'COOLDOWN'
        ? 'Wait a minute before asking for another code'
        : 'Too many codes requested today';
    throw new AppError('TOO_MANY_REQUESTS', 429, message);
  }

  /** Consumes the code when it is right. Five wrong attempts burn it. */
  async verify(purpose: OtpPurpose, email: string, code: string): Promise<void> {
    const subject = this.subject(purpose, email);
    const result = await this.redis.client.eval(
      VERIFY_SCRIPT,
      1,
      `otp:${subject}`,
      this.hashCode(subject, code),
      MAX_WRONG_ATTEMPTS,
    );
    if (result === 'OK') return;
    if (result === 'INVALID') throw new AppError('OTP_INVALID', 400, 'Invalid code');
    throw new AppError('OTP_EXPIRED', 400, 'Code expired or never requested');
  }

  private subject(purpose: OtpPurpose, email: string): string {
    return this.hmac(`${purpose}:${email}`);
  }

  private hashCode(subject: string, code: string): string {
    return this.hmac(`${subject}:${code}`);
  }

  private hmac(value: string): string {
    return createHmac('sha256', this.config.otpHmacSecret).update(value).digest('hex');
  }
}
