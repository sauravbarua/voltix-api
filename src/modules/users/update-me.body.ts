import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { frenchPhoneSchema } from '../../common/french-phone';
import { nameSchema } from '../auth/auth-schemas';

// Only these three fields can be changed here: the email, the role and the password have their own flows.
export const updateMeBodySchema = z
  .object({
    firstName: nameSchema.optional(),
    lastName: nameSchema.optional(),
    // null removes the number.
    phone: frenchPhoneSchema.nullable().optional(),
  })
  .refine(
    (body) => Object.values(body).some((value) => value !== undefined),
    'At least one field is required',
  );

export class UpdateMeBody extends createZodDto(updateMeBodySchema) {}
