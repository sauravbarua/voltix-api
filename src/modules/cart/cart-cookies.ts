import type { CookieOptions, Response } from 'express';
import { CART_COOKIE } from '../../common/auth/cookie-names';
import type { AppConfig } from '../../config/app.config';

type CookieJar = Pick<Response, 'cookie' | 'clearCookie'>;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function options(config: AppConfig): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production', path: '/' };
}

export function setCartCookie(response: CookieJar, config: AppConfig, token: string): void {
  response.cookie(CART_COOKIE, token, {
    ...options(config),
    maxAge: config.cartTtlDays * MS_PER_DAY,
  });
}

/** The path must match the one used to set the cookie, or the browser keeps it. */
export function clearCartCookie(response: Pick<Response, 'clearCookie'>, config: AppConfig): void {
  response.clearCookie(CART_COOKIE, options(config));
}
