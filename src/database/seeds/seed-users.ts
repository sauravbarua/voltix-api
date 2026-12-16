import { hash } from 'bcrypt';
import type { Env } from '../../config/env.schema';
import { users } from '../schema';
import type { SeedTransaction } from './seed-reference';

type NewUser = typeof users.$inferInsert;

// Fictional people; example.test is a reserved domain that never receives mail.
export const DEMO_CUSTOMERS = [
  { email: 'camille.martin@example.test', firstName: 'Camille', lastName: 'Martin' },
  { email: 'lucas.bernard@example.test', firstName: 'Lucas', lastName: 'Bernard' },
  { email: 'chloe.dubois@example.test', firstName: 'Chloé', lastName: 'Dubois' },
  { email: 'hugo.moreau@example.test', firstName: 'Hugo', lastName: 'Moreau' },
  { email: 'lea.laurent@example.test', firstName: 'Léa', lastName: 'Laurent' },
];

/**
 * The admin, and the demo customers only when DEMO_PASSWORD is set. Everyone is verified.
 * Hashing is slow on purpose, so it is done here, before the seed transaction opens.
 */
export async function buildSeedUsers(env: Env): Promise<NewUser[]> {
  const now = new Date();
  const verified = { emailVerifiedAt: now, termsAcceptedAt: now };
  const admin: NewUser = {
    email: env.ADMIN_EMAIL,
    passwordHash: await hash(env.ADMIN_PASSWORD, env.BCRYPT_COST),
    role: 'ADMIN',
    firstName: 'Admin',
    lastName: 'Voltix',
    ...verified,
  };
  if (!env.DEMO_PASSWORD) return [admin];

  const demoHash = await hash(env.DEMO_PASSWORD, env.BCRYPT_COST);
  return [
    admin,
    ...DEMO_CUSTOMERS.map((customer) => ({
      ...customer,
      passwordHash: demoHash,
      role: 'CUSTOMER' as const,
      ...verified,
    })),
  ];
}

/** Idempotent: an existing email is left as it is, password included. Returns the new rows. */
export async function seedUsers(tx: SeedTransaction, rows: NewUser[]): Promise<number> {
  const inserted = await tx
    .insert(users)
    .values(rows)
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  return inserted.length;
}
