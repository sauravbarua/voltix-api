import { randomUUID } from 'node:crypto';

/** A value that cannot collide with another factory row, even across test files. */
export function unique(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}
