import { createHash, randomBytes } from 'node:crypto';

/** The guest's secret, for the cookie. Only its hash is stored, like a refresh token. */
export const newCartToken = (): string => randomBytes(32).toString('base64url');

export const hashCartToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
