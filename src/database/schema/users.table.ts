import { sql } from 'drizzle-orm';
import { check, pgTable, text } from 'drizzle-orm/pg-core';
import { id, instant, timestamps } from './columns';
import { userRole } from './enums';

export const users = pgTable(
  'users',
  {
    id,
    email: text('email').notNull().unique(),
    // Null for an account that signed up with Google and never set a password.
    passwordHash: text('password_hash'),
    // Google's stable account id (the `sub` claim), not the email, which can change.
    googleId: text('google_id').unique(),
    role: userRole('role').notNull().default('CUSTOMER'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone'),
    emailVerifiedAt: instant('email_verified_at'),
    termsAcceptedAt: instant('terms_accepted_at').notNull(),
    ...timestamps,
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('users_has_credential', sql`${t.passwordHash} is not null or ${t.googleId} is not null`),
  ],
);
