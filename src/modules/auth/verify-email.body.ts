import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { emailSchema, otpCodeSchema } from './auth-schemas';

export const verifyEmailBodySchema = z.object({ email: emailSchema, code: otpCodeSchema });

export class VerifyEmailBody extends createZodDto(verifyEmailBodySchema) {}
