import type { CookieOptions, Response } from 'express';
import { ACCESS_COOKIE, OAUTH_STATE_COOKIE, REFRESH_COOKIE } from '../../common/auth/cookie-names';
import type { AppConfig } from '../../config/app.config';

// The refresh cookie is only sent to the auth routes, where it is needed.
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

type CookieJar = Pick<Response, 'cookie' | 'clearCookie'>;

function options(config: AppConfig, path: string): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production', path };
}

export function setSessionCookies(
  response: CookieJar,
  config: AppConfig,
  session: { accessToken: string; refreshToken: string },
): void {
  response.cookie(ACCESS_COOKIE, session.accessToken, {
    ...options(config, '/'),
    maxAge: config.accessTokenTtlMinutes * MS_PER_MINUTE,
  });
  response.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...options(config, REFRESH_COOKIE_PATH),
    maxAge: config.refreshTokenTtlDays * MS_PER_DAY,
  });
}

/** The path must match the one used to set the cookie, or the browser keeps it. */
export function clearSessionCookies(response: CookieJar, config: AppConfig): void {
  response.clearCookie(ACCESS_COOKIE, options(config, '/'));
  response.clearCookie(REFRESH_COOKIE, options(config, REFRESH_COOKIE_PATH));
}

/** The Google sign-in has ten minutes, like the state stored in Redis. */
const OAUTH_STATE_MAX_AGE_MS = 10 * MS_PER_MINUTE;

export function setOAuthStateCookie(response: CookieJar, config: AppConfig, state: string): void {
  response.cookie(OAUTH_STATE_COOKIE, state, {
    ...options(config, REFRESH_COOKIE_PATH),
    maxAge: OAUTH_STATE_MAX_AGE_MS,
  });
}

export function clearOAuthStateCookie(response: CookieJar, config: AppConfig): void {
  response.clearCookie(OAUTH_STATE_COOKIE, options(config, REFRESH_COOKIE_PATH));
}
