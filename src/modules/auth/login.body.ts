import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { fitsBcrypt } from '../../common/password-rules';

export const loginBodySchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // No minimum here: a wrong short password is just a failed login, not a validation error.
  password: z.string().min(1).refine(fitsBcrypt, 'Must be at most 72 bytes'),
});

export class LoginBody extends createZodDto(loginBodySchema) {}
