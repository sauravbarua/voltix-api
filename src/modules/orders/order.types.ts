import type { AddressSnapshot } from '../../database/schema';
import type { ImageRef, Money } from '../catalog/catalog.types';

export type OrderStatus =
  'PENDING_PAYMENT' | 'PAID' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'EXPIRED';

export interface OrderItem {
  id: string;
  productName: string;
  productSlug: string;
  variantLabel: string;
  sku: string;
  image: ImageRef | null;
  unitPriceCents: Money;
  quantity: number;
  lineTotalCents: Money;
  canReview: boolean;
}

export interface Order {
  id: string;
  number: string;
  status: OrderStatus;
  createdAt: string;
  /** Only while the order is waiting for payment: afterwards the stock is no longer held. */
  expiresAt: string | null;
  paidAt: string | null;
  items: OrderItem[];
  subtotalCents: Money;
  shippingCents: Money;
  vatIncludedCents: Money;
  totalCents: Money;
  shippingAddress: AddressSnapshot;
  timeline: { status: string; at: string }[];
  tracking: { carrier: string | null; trackingNumber: string | null } | null;
  canCancel: boolean;
}
