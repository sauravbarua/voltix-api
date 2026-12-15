import { z } from 'zod';
import { frenchPhoneSchema } from '../../common/french-phone';
import { frenchPostalCodeSchema } from '../../common/french-postal-code';
import { nameSchema } from '../auth/auth-schemas';

/** Trimmed, and an empty value means "none": the column stores null, never an empty string. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable();

const requiredText = (max: number) => z.string().trim().min(1).max(max);

/** Only France is delivered: another country is refused, not silently stored as France. */
const countrySchema = z.literal('FR', { error: 'Only France is supported' });

export const addressFields = {
  label: optionalText(50),
  firstName: nameSchema,
  lastName: nameSchema,
  line1: requiredText(100),
  line2: optionalText(100),
  postalCode: frenchPostalCodeSchema,
  city: requiredText(100),
  country: countrySchema,
  phone: frenchPhoneSchema,
};
