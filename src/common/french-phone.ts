import { z } from 'zod';

const SEPARATORS = /[\s.\-()]/g;
const NATIONAL_NUMBER = /^0[1-9]\d{8}$/;

/**
 * `06 12 34 56 78`, `06.12.34.56.78`, `+33 6 12 34 56 78` and `0033612345678` all become
 * `+33612345678`. Anything that is not a metropolitan French number gives null.
 */
export function normalizeFrenchPhone(input: string): string | null {
  let digits = input.replace(SEPARATORS, '');
  if (digits.startsWith('+33')) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith('0033')) digits = `0${digits.slice(4)}`;
  return NATIONAL_NUMBER.test(digits) ? `+33${digits.slice(1)}` : null;
}

export const frenchPhoneSchema = z
  .string()
  .max(30)
  .transform(normalizeFrenchPhone)
  .pipe(z.string({ error: 'Must be a French phone number' }));
