import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { addressFields } from './address-fields';

// `isDefault` can only be turned on: the default moves by choosing another address, so a book
// that has addresses always has exactly one default.
export const updateAddressBodySchema = z
  .object({
    label: addressFields.label.optional(),
    firstName: addressFields.firstName.optional(),
    lastName: addressFields.lastName.optional(),
    line1: addressFields.line1.optional(),
    line2: addressFields.line2.optional(),
    postalCode: addressFields.postalCode.optional(),
    city: addressFields.city.optional(),
    country: addressFields.country.optional(),
    phone: addressFields.phone.optional(),
    isDefault: z
      .literal(true, { error: 'The default moves by choosing another address' })
      .optional(),
  })
  .refine(
    (body) => Object.values(body).some((value) => value !== undefined),
    'At least one field is required',
  );

export class UpdateAddressBody extends createZodDto(updateAddressBodySchema) {}
