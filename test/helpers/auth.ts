import { JwtService } from '@nestjs/jwt';
import type { Role } from '../../src/common/auth/auth-user';
import type { Database } from '../../src/database/database.type';
import { TokenService } from '../../src/modules/auth/token.service';
import { createUser, type UserOptions, type UserRow } from '../factories/user.factory';
import { testConfig } from './test-config';

/** Inserts a verified user with the given role. */
export function createTestUser(
  db: Database,
  role: Role = 'CUSTOMER',
  options: Omit<UserOptions, 'role'> = {},
): Promise<UserRow> {
  return createUser(db, { ...options, role });
}

/** A Bearer header with a real access token, signed by the real TokenService. */
export async function authHeaders(
  user: Pick<UserRow, 'id' | 'role'>,
): Promise<{ Authorization: string }> {
  const tokens = new TokenService(new JwtService(), testConfig());
  return { Authorization: `Bearer ${await tokens.signAccess(user)}` };
}
