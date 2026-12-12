import { hash } from 'bcrypt';
import type { Role } from '../../src/common/auth/auth-user';
import type { Database } from '../../src/database/database.type';
import { users } from '../../src/database/schema';
import { unique } from './unique';

export type UserRow = typeof users.$inferSelect;

export interface UserOptions {
  role?: Role;
  /** Hashed with a low cost. Without it the user has a placeholder hash and cannot log in. */
  password?: string;
  /** Defaults to true: login refuses an unverified email. */
  emailVerified?: boolean;
}

const TEST_BCRYPT_COST = 4;

export async function createUser(db: Database, options: UserOptions = {}): Promise<UserRow> {
  const { role = 'CUSTOMER', password, emailVerified = true } = options;
  const [user] = await db
    .insert(users)
    .values({
      email: `${unique('user')}@example.test`,
      passwordHash:
        password === undefined ? 'not-a-real-hash' : await hash(password, TEST_BCRYPT_COST),
      role,
      firstName: 'Test',
      lastName: 'Customer',
      emailVerifiedAt: emailVerified ? new Date() : null,
      termsAcceptedAt: new Date(),
    })
    .returning();
  return user;
}
