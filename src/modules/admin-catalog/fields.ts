import { z } from 'zod';

export const slugField = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lower-case letters, digits and single dashes only');

/** An attribute key such as `ram_gb`: it is used in filters and in `attributes` objects. */
export const keyField = z
  .string()
  .trim()
  .max(40)
  .regex(/^[a-z][a-z0-9_]*$/, 'lower-case letters, digits and underscores, starting with a letter');

/** A PATCH body: every field optional, but not an empty object. */
export const atLeastOneField = (value: object): boolean =>
  Object.values(value).some((field) => field !== undefined);
export const NOTHING_TO_UPDATE = 'Send at least one field to update';

export const pageFields = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
