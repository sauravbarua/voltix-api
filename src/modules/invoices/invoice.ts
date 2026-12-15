import type { AddressSnapshot } from '../../database/schema/address-snapshot';
import { DEMO_SELLER } from './seller';

export interface InvoiceLine {
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface Invoice {
  number: string;
  orderNumber: string;
  issuedAt: Date;
  sellerName: string;
  sellerLines: readonly string[];
  customerName: string;
  customerLines: string[];
  lines: InvoiceLine[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  vatIncludedCents: number;
}

/** What an invoice needs from a paid order. Structural, so the database rows fit as they are. */
export interface InvoiceOrder {
  number: string;
  paidAt: Date;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  vatIncludedCents: number;
  shippingAddress: AddressSnapshot;
}

export interface InvoiceItem {
  productName: string;
  variantLabel: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

/**
 * DEMO numbering: `VX-2026-000123` becomes `FA-2026-000123`. A real invoice number comes from a
 * gapless counter of its own, so that one voided order never leaves a hole in the sequence.
 */
export function invoiceNumber(orderNumber: string): string {
  return orderNumber.startsWith('VX-') ? `FA-${orderNumber.slice(3)}` : `FA-${orderNumber}`;
}

export function invoiceFilename(invoice: Pick<Invoice, 'number'>): string {
  return `facture-${invoice.number}.pdf`;
}

/** The customer is the person at the shipping address: the order stores no separate billing address yet. */
export function buildInvoice(order: InvoiceOrder, items: InvoiceItem[]): Invoice {
  const address = order.shippingAddress;
  return {
    number: invoiceNumber(order.number),
    orderNumber: order.number,
    issuedAt: order.paidAt,
    sellerName: DEMO_SELLER.name,
    sellerLines: DEMO_SELLER.lines,
    customerName: `${address.firstName} ${address.lastName}`,
    customerLines: [
      address.line1,
      ...(address.line2 ? [address.line2] : []),
      `${address.postalCode} ${address.city}`,
      'France',
    ],
    lines: items.map((item) => ({
      name: item.variantLabel ? `${item.productName} (${item.variantLabel})` : item.productName,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      lineTotalCents: item.lineTotalCents,
    })),
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    totalCents: order.totalCents,
    vatIncludedCents: order.vatIncludedCents,
  };
}
