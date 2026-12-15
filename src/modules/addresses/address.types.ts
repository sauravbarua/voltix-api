import type { AddressSnapshot } from '../../database/schema';

/** An address of the address book: what an order will copy at checkout, plus what the book needs. */
export interface Address extends AddressSnapshot {
  id: string;
  label: string | null;
  isDefault: boolean;
}
