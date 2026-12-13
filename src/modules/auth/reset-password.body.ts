import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { emailSchema, newPasswordSchema, otpCodeSchema } from './auth-schemas';

export const resetPasswordBodySchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  newPassword: newPasswordSchema,
});

export class ResetPasswordBody extends createZodDto(resetPasswordBodySchema) {}
