import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { emailSchema, nameSchema, newPasswordSchema } from './auth-schemas';

export const signUpBodySchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  firstName: nameSchema,
  lastName: nameSchema,
  acceptsTerms: z.literal(true, { error: 'The terms must be accepted' }),
});

export class SignUpBody extends createZodDto(signUpBodySchema) {}
