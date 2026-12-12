import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppConfig } from '../../config/app.config';
import { ACCESS_COOKIE, CART_COOKIE, REFRESH_COOKIE } from '../auth/cookie-names';
import { readCookie } from '../auth/read-cookie';
import { REQUIRE_ORIGIN_KEY } from '../decorators/require-origin.decorator';
import { AppError } from '../errors/app-error';

const CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const COOKIE_CREDENTIALS = [ACCESS_COOKIE, REFRESH_COOKIE, CART_COOKIE];

/**
 * CSRF protection. A browser attaches cookies to cross-site requests, so a request that
 * changes data and relies on a cookie must come from the web app's origin. Bearer requests
 * carry no cookie and are not affected. It is never skipped, not even in tests.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!CHANGING_METHODS.has(request.method)) return true;

    const required = this.reflector.getAllAndOverride<boolean | undefined>(REQUIRE_ORIGIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const usesCookies = COOKIE_CREDENTIALS.some((name) => readCookie(request, name) !== undefined);
    if (!required && !usesCookies) return true;

    if (request.headers.origin !== this.config.webOrigin) {
      throw new AppError('FORBIDDEN', 403, 'Origin not allowed');
    }
    return true;
  }
}
