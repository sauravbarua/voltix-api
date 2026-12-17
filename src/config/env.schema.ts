import { z } from 'zod';
import { fitsBcrypt, MIN_PASSWORD_LENGTH } from '../common/password-rules';

const isHttpOrigin = (value: string): boolean =>
  URL.canParse(value) && /^https?:/.test(value) && new URL(value).origin === value;

const MIN_PRODUCTION_ADMIN_PASSWORD = 12;
const MIN_PRODUCTION_BCRYPT_COST = 12;

// An empty value in .env (as in .env.example) means "not set".
const optionalText = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .refine(fitsBcrypt, 'must be at most 72 bytes (bcrypt ignores the rest)');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535),
    WEB_ORIGIN: z
      .string()
      .refine(isHttpOrigin, 'must be an origin such as http://localhost:3000 (no path or slash)'),
    SWAGGER_ENABLED: z.enum(['true', 'false']).transform((value) => value === 'true'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z
      .url({ protocol: /^rediss?$/ })
      .refine(
        (value) => /^(\/\d*)?$/.test(new URL(value).pathname),
        'the database must be a number',
      ),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535),
    SMTP_SECURE: z.enum(['true', 'false']).transform((value) => value === 'true'),
    SMTP_USER: optionalText,
    SMTP_PASS: optionalText,
    MAIL_FROM: z
      .string()
      .min(3)
      .refine((value) => value.includes('@'), 'must contain an address'),
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    OTP_HMAC_SECRET: z.string().min(32, 'must be at least 32 characters'),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GOOGLE_REDIRECT_URI: z.url({ protocol: /^https?$/ }),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    CART_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    SHIPPING_FEE_CENTS: z.coerce.number().int().min(0).default(490),
    FREE_SHIPPING_THRESHOLD_CENTS: z.coerce.number().int().min(0).default(5000),
    // Test mode only. The prefix check catches a pasted publishable key (pk_) or a restricted one (rk_).
    STRIPE_SECRET_KEY: z
      .string()
      .regex(/^sk_(test|live)_\S+$/, 'must be a Stripe secret key (sk_test_...)'),
    // The signing secret `stripe listen` prints (whsec_...), or the one of the endpoint in the dashboard.
    STRIPE_WEBHOOK_SECRET: z
      .string()
      .regex(/^whsec_\S+$/, 'must be a Stripe webhook signing secret (whsec_...)'),
    // How long a pending order holds its stock. Stripe refuses a session shorter than 30 minutes or longer than 24 hours.
    CHECKOUT_RESERVATION_MINUTES: z.coerce.number().int().min(30).max(1380).default(30),
    // From the Cloudinary dashboard, API keys page. Product, brand and category images live there.
    CLOUDINARY_CLOUD_NAME: z.string().trim().min(1),
    CLOUDINARY_API_KEY: z.string().trim().min(1),
    CLOUDINARY_API_SECRET: z.string().trim().min(1),
    ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
    ADMIN_PASSWORD: password,
    // A blank value (as in .env.example) means "no demo customers".
    DEMO_PASSWORD: password.optional().or(z.literal('').transform(() => undefined)),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_PASS'],
        message: 'SMTP_USER and SMTP_PASS must be set together',
      });
    }
    // The redirect target is a page of the web app, which must be allowed to receive the code.
    if (new URL(env.GOOGLE_REDIRECT_URI).origin !== env.WEB_ORIGIN) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_REDIRECT_URI'],
        message: 'must be a page of WEB_ORIGIN',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.STRIPE_SECRET_KEY.startsWith('sk_live_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['STRIPE_SECRET_KEY'],
        message: 'a live key is refused: this project runs in Stripe test mode only',
      });
    }
    if (env.SWAGGER_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['SWAGGER_ENABLED'],
        message: 'must be false in production (the API documentation is not public)',
      });
    }
    if (!env.SMTP_USER) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_USER'],
        message: 'is required in production (no unauthenticated mail)',
      });
    }
    if (env.ADMIN_PASSWORD.length < MIN_PRODUCTION_ADMIN_PASSWORD) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_PASSWORD'],
        message: `must be at least ${MIN_PRODUCTION_ADMIN_PASSWORD} characters in production`,
      });
    }
    if (env.BCRYPT_COST < MIN_PRODUCTION_BCRYPT_COST) {
      ctx.addIssue({
        code: 'custom',
        path: ['BCRYPT_COST'],
        message: `must be at least ${MIN_PRODUCTION_BCRYPT_COST} in production`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
