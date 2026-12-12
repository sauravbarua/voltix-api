import { sql } from 'drizzle-orm';
import { check, pgTable, text } from 'drizzle-orm/pg-core';
import { id, instant, timestamps } from './columns';
import { userRole } from './enums';

export const users = pgTable(
  'users',
  {
    id,
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: userRole('role').notNull().default('CUSTOMER'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone'),
    emailVerifiedAt: instant('email_verified_at'),
    termsAcceptedAt: instant('terms_accepted_at').notNull(),
    ...timestamps,
  },
  (t) => [check('users_email_lowercase', sql`${t.email} = lower(${t.email})`)],
);
