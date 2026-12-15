import type { addresses } from '../../database/schema';
import type { Address } from './address.types';

export function toAddress(row: typeof addresses.$inferSelect): Address {
  return {
    id: row.id,
    label: row.label,
    firstName: row.firstName,
    lastName: row.lastName,
    line1: row.line1,
    line2: row.line2,
    postalCode: row.postalCode,
    city: row.city,
    // The table's CHECK allows nothing else.
    country: 'FR',
    phone: row.phone,
    isDefault: row.isDefault,
  };
}
