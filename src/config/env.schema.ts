import { z } from 'zod';
import { fitsBcrypt, MIN_PASSWORD_LENGTH } from '../common/password-rules';

const isHttpOrigin = (value: string): boolean =>
  URL.canParse(value) && /^https?:/.test(value) && new URL(value).origin === value;

const MIN_PRODUCTION_ADMIN_PASSWORD = 12;
const MIN_PRODUCTION_BCRYPT_COST = 12;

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
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()),
    ADMIN_PASSWORD: password,
    // A blank value (as in .env.example) means "no demo customers".
    DEMO_PASSWORD: password.optional().or(z.literal('').transform(() => undefined)),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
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
