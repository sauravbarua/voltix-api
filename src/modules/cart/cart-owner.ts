import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../common/auth/auth-user';
import { CART_COOKIE } from '../../common/auth/cookie-names';
import { readCookie } from '../../common/auth/read-cookie';

/** Whose cart a request is about: a logged-in user's, or the guest the cookie names. */
export type CartOwner =
  { kind: 'user'; userId: string } | { kind: 'guest'; token: string | undefined };

/** A logged-in user always wins over a leftover cart cookie: their cart is theirs, the cookie is merged at login. */
export const CurrentCartOwner = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CartOwner => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.user) return { kind: 'user', userId: request.user.id };
    return { kind: 'guest', token: readCookie(request, CART_COOKIE) };
  },
);
