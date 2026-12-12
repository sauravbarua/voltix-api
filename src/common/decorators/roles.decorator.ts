import { SetMetadata } from '@nestjs/common';
import type { Role } from '../auth/auth-user';

export const ROLES_KEY = 'roles';

/** Only users with one of these roles may call the route. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
