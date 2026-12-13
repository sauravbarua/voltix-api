import type { Request } from 'express';

export type Role = 'CUSTOMER' | 'ADMIN';

/** The user as the API shows it, and as the guards attach it to the request. */
export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  firstName: string;
  lastName: string;
  phone: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}
