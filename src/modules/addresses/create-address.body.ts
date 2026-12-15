import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { addressFields } from './address-fields';

export const createAddressBodySchema = z.object({
  label: addressFields.label.optional(),
  firstName: addressFields.firstName,
  lastName: addressFields.lastName,
  line1: addressFields.line1,
  line2: addressFields.line2.optional(),
  postalCode: addressFields.postalCode,
  city: addressFields.city,
  country: addressFields.country.optional(),
  phone: addressFields.phone,
  // The first address of a book is always the default, whatever is sent here.
  isDefault: z.boolean().optional(),
});

export class CreateAddressBody extends createZodDto(createAddressBodySchema) {}
