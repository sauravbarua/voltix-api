import type { AppError } from '../../src/common/errors/app-error';
import { RedisService } from '../../src/infrastructure/redis/redis.service';
import { OtpService } from '../../src/modules/auth/otp.service';
import { testConfig } from '../helpers/test-config';
import { startTestRedis, type TestRedis } from '../helpers/test-redis';

const SIX_DIGITS = /^\d{6}$/;
const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected a rejection');
};

describe('OtpService on a real Redis', () => {
  let redis: TestRedis;
  let redisService: RedisService;
  let otp: OtpService;
  let counter = 0;
  const nextEmail = () => `otp-${++counter}@example.test`;
  const skipCooldown = async () => {
    const keys = await redisService.client.keys('otp:cooldown:*');
    if (keys.length > 0) await redisService.client.del(...keys);
  };

  beforeAll(async () => {
    redis = await startTestRedis();
    const config = testConfig({ REDIS_URL: redis.url });
    redisService = new RedisService(config);
    await redisService.onModuleInit();
    otp = new OtpService(redisService, config);
  });
  afterAll(async () => {
    await redisService?.onModuleDestroy();
    await redis?.stop();
  });

  it('issues a six-digit code that verifies once, then is gone', async () => {
    const email = nextEmail();
    const code = await otp.issue('EMAIL_VERIFICATION', email);

    expect(code).toMatch(SIX_DIGITS);
    await otp.verify('EMAIL_VERIFICATION', email, code);
    expect((await rejection(otp.verify('EMAIL_VERIFICATION', email, code))).code).toBe(
      'OTP_EXPIRED',
    );
  });

  it('keeps neither the email nor the code in Redis, and expires the code after 10 minutes', async () => {
    await redisService.client.flushdb(); // so every key below belongs to this one code
    const email = nextEmail();
    const code = await otp.issue('PASSWORD_RESET', email);

    const keys = await redisService.client.keys('otp:*');
    const codeKey = keys.find((key) => /^otp:[0-9a-f]{64}$/.test(key));
    expect(keys).toHaveLength(3); // the code, the cooldown and the send counter
    expect(codeKey).toBeDefined();

    const stored = await redisService.client.hgetall(codeKey ?? '');
    const dump = JSON.stringify([keys, stored]);
    expect(dump).not.toContain(email);
    expect(dump).not.toContain(`"${code}"`);
    expect(await redisService.client.ttl(codeKey ?? '')).toBeGreaterThan(590);
  });

  it('answers OTP_INVALID for a wrong code and burns the code after five wrong attempts', async () => {
    const email = nextEmail();
    const code = await otp.issue('EMAIL_VERIFICATION', email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 5; attempt++) {
      expect((await rejection(otp.verify('EMAIL_VERIFICATION', email, wrong))).code).toBe(
        'OTP_INVALID',
      );
    }
    expect((await rejection(otp.verify('EMAIL_VERIFICATION', email, code))).code).toBe(
      'OTP_EXPIRED',
    );
  });

  it('still accepts the right code after four wrong attempts', async () => {
    const email = nextEmail();
    const code = await otp.issue('EMAIL_VERIFICATION', email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 4; attempt++) {
      await rejection(otp.verify('EMAIL_VERIFICATION', email, wrong));
    }
    await otp.verify('EMAIL_VERIFICATION', email, code);
  });

  it('does not let a code of one purpose or one address work for another', async () => {
    const email = nextEmail();
    const code = await otp.issue('EMAIL_VERIFICATION', email);

    expect((await rejection(otp.verify('PASSWORD_RESET', email, code))).code).toBe('OTP_EXPIRED');
    expect((await rejection(otp.verify('EMAIL_VERIFICATION', nextEmail(), code))).code).toBe(
      'OTP_EXPIRED',
    );
    await otp.verify('EMAIL_VERIFICATION', email, code);
  });

  it('refuses a second code within 60 seconds with 429, and a new code replaces the old one', async () => {
    const email = nextEmail();
    const first = await otp.issue('PASSWORD_RESET', email);
    const blocked = await rejection(otp.issue('PASSWORD_RESET', email));
    expect(blocked.statusCode).toBe(429);
    expect(blocked.code).toBe('TOO_MANY_REQUESTS');

    await skipCooldown();
    const second = await otp.issue('PASSWORD_RESET', email);
    if (second !== first) {
      expect((await rejection(otp.verify('PASSWORD_RESET', email, first))).code).toBe(
        'OTP_INVALID',
      );
    }
    await otp.verify('PASSWORD_RESET', email, second);
  });

  it('caps the codes per address and purpose at 10 a day, and the cap is per purpose', async () => {
    const email = nextEmail();
    for (let sent = 1; sent <= 10; sent++) {
      await otp.issue('EMAIL_VERIFICATION', email);
      await skipCooldown();
    }
    const refused = await rejection(otp.issue('EMAIL_VERIFICATION', email));
    expect(refused.statusCode).toBe(429);
    expect(refused.message).toBe('Too many codes requested today');

    await otp.issue('PASSWORD_RESET', email); // another purpose has its own budget
  });

  it('lets exactly one of 20 parallel requests consume a code', async () => {
    const email = nextEmail();
    const code = await otp.issue('EMAIL_VERIFICATION', email);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => otp.verify('EMAIL_VERIFICATION', email, code)),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(failures.map((failure) => (failure.reason as AppError).code)).toEqual(
      Array(19).fill('OTP_EXPIRED'),
    );
  });
});
