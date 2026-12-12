import type { Database } from '../../src/database/database.type';
import { users } from '../../src/database/schema';
import { unique } from './unique';

export type UserRow = typeof users.$inferSelect;

/** The password hash is a placeholder: nothing logs in before Phase 6. */
export async function createUser(db: Database): Promise<UserRow> {
  const [user] = await db
    .insert(users)
    .values({
      email: `${unique('user')}@example.test`,
      passwordHash: 'not-a-real-hash',
      firstName: 'Test',
      lastName: 'Customer',
      emailVerifiedAt: new Date(),
      termsAcceptedAt: new Date(),
    })
    .returning();
  return user;
}
