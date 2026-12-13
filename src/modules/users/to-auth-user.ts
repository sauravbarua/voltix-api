import type { AuthUser } from '../../common/auth/auth-user';
import type { users } from '../../database/schema';

/** The public part of a user row: never the password hash. */
export function toAuthUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
  };
}
