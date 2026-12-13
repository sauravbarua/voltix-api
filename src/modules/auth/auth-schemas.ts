import { z } from 'zod';
import { fitsBcrypt, MIN_PASSWORD_LENGTH } from '../../common/password-rules';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .refine(fitsBcrypt, 'Must be at most 72 bytes');

export const otpCodeSchema = z.string().regex(/^\d{6}$/, 'Must be 6 digits');

export const nameSchema = z.string().trim().min(1).max(100);
