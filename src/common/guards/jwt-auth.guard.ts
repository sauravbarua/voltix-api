import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/auth-user';
import { ACCESS_COOKIE } from '../auth/cookie-names';
import { readCookie } from '../auth/read-cookie';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AppError } from '../errors/app-error';
import { TokenService } from '../../modules/auth/token.service';
import { toAuthUser } from '../../modules/users/to-auth-user';
import { UsersService } from '../../modules/users/users.service';

const BEARER_PREFIX = 'Bearer ';

// Bearer exists for Postman and tests; the web app uses the cookie.
function extractAccessToken(request: AuthenticatedRequest): string | undefined {
  const header = request.headers.authorization;
  if (header?.startsWith(BEARER_PREFIX)) return header.slice(BEARER_PREFIX.length).trim();
  return readCookie(request, ACCESS_COOKIE);
}

/**
 * Global guard: every route needs a valid access token unless it is @Public(). A route with
 * @OptionalAuth() also accepts a request with no token at all, but never a bad one.
 * The user is loaded on every request, so a role change or a deleted account applies at once.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractAccessToken(request);
    if (!token) {
      const optional = this.reflector.getAllAndOverride<boolean | undefined>(OPTIONAL_AUTH_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (optional) return true;
      throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
    }

    const claims = await this.tokens.verifyAccess(token);
    const user = await this.users.findById(claims.sub);
    if (!user) throw new AppError('UNAUTHORIZED', 401, 'Authentication required');

    request.user = toAuthUser(user);
    return true;
  }
}
