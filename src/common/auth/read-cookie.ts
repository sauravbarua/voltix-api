import type { Request } from 'express';

/** A cookie value, or undefined when the cookie is missing or empty. */
export function readCookie(request: Request, name: string): string | undefined {
  const jar = request.cookies as Record<string, unknown> | undefined;
  const value = jar?.[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
