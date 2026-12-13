import type { ImageRef, Money } from '../catalog/catalog.types';
import type { Availability } from '../inventory/availability';

export interface CartLine {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantLabel: string;
  sku: string;
  image: ImageRef | null;
  unitPriceCents: Money;
  compareAtPriceCents: Money | null;
  priceChanged: boolean;
  quantity: number;
  lineTotalCents: Money;
  availability: Availability;
  availableQuantity: number | null;
  issue: 'UNAVAILABLE' | 'QUANTITY_EXCEEDS_STOCK' | null;
}

export interface CartTotals {
  subtotalCents: Money;
  shippingCents: Money;
  vatIncludedCents: Money;
  totalCents: Money;
  freeShippingRemainingCents: Money;
}

export interface Cart {
  id: string;
  lines: CartLine[];
  itemCount: number;
  totals: CartTotals;
}
