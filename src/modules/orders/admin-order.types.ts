import type { Order, OrderStatus } from './order.types';

export interface AdminOrderSummary {
  id: string;
  number: string;
  status: OrderStatus;
  email: string;
  customerName: string;
  itemCount: number;
  totalCents: number;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface AdminOrderPage {
  items: AdminOrderSummary[];
  page: number;
  pageSize: number;
  total: number;
}

/** The customer's `Order` plus who bought it. The customer-only flags are always false for an admin. */
export interface AdminOrder extends Order {
  email: string;
  customer: { id: string; firstName: string; lastName: string };
}
