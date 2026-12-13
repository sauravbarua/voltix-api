import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { emailSchema } from './auth-schemas';

export const emailBodySchema = z.object({ email: emailSchema });

export class EmailBody extends createZodDto(emailBodySchema) {}
