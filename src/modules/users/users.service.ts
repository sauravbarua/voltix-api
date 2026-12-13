import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../../database/database.type';
import { users } from '../../database/schema';

export type UserRow = typeof users.$inferSelect;
type NewUser = typeof users.$inferInsert;
type Updater = Pick<Database, 'update'>;

export interface ProfilePatch {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
}

@Injectable()
export class UsersService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findById(id: string): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row;
  }

  /** `email` must already be lower-case, as the column is. */
  async findByEmail(email: string): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return row;
  }

  async findByGoogleId(googleId: string): Promise<UserRow | undefined> {
    const [row] = await this.db.select().from(users).where(eq(users.googleId, googleId)).limit(1);
    return row;
  }

  /** Undefined when the email (or the Google id) already belongs to someone: the database decides. */
  async create(values: NewUser): Promise<UserRow | undefined> {
    const [row] = await this.db.insert(users).values(values).onConflictDoNothing().returning();
    return row;
  }

  /**
   * A second sign-up with an email nobody has verified yet: the new details replace the old
   * ones, so whoever registered first without owning the address cannot keep the account.
   * Undefined when the account does not exist or is already verified.
   */
  async replaceUnverified(
    email: string,
    values: Pick<NewUser, 'passwordHash' | 'firstName' | 'lastName' | 'termsAcceptedAt'>,
  ): Promise<UserRow | undefined> {
    const [row] = await this.db
      .update(users)
      .set(values)
      .where(and(eq(users.email, email), isNull(users.emailVerifiedAt)))
      .returning();
    return row;
  }

  async markEmailVerified(email: string): Promise<void> {
    await this.db
      .update(users)
      .set({ emailVerifiedAt: sql`now()` })
      .where(and(eq(users.email, email), isNull(users.emailVerifiedAt)));
  }

  /** Receiving the reset code proves the mailbox is theirs, so the email counts as verified too. */
  async setPassword(id: string, passwordHash: string, executor: Updater = this.db): Promise<void> {
    await executor
      .update(users)
      .set({ passwordHash, emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())` })
      .where(eq(users.id, id));
  }

  async updateProfile(id: string, patch: ProfilePatch): Promise<UserRow | undefined> {
    const [row] = await this.db.update(users).set(patch).where(eq(users.id, id)).returning();
    return row;
  }

  /**
   * Attaches a Google account to an existing account, once. When the email had never been
   * verified, the same statement also drops the password and verifies it: a stranger who
   * registered with this address cannot keep a way in. Undefined when a Google account is
   * already attached.
   */
  async linkGoogle(
    id: string,
    googleId: string,
    executor: Updater = this.db,
  ): Promise<UserRow | undefined> {
    const [row] = await executor
      .update(users)
      .set({
        googleId,
        passwordHash: sql`case when ${users.emailVerifiedAt} is null then null else ${users.passwordHash} end`,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
      })
      .where(and(eq(users.id, id), isNull(users.googleId)))
      .returning();
    return row;
  }
}
