import type { AddressSnapshot } from '../../database/schema/address-snapshot';

/** How long a one-time code stays valid. The OTP store (Phase 8) uses the same value. */
export const OTP_VALIDITY_MINUTES = 10;

export interface OrderLine {
  name: string;
  quantity: number;
  unitPriceCents: number;
}

export interface OrderSummary {
  firstName: string;
  orderId: string;
  /** The human-readable order number shown to the customer. */
  orderNumber: string;
}

interface OtpData {
  firstName: string;
  code: string;
}

export interface OrderConfirmationData extends OrderSummary {
  lines: OrderLine[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  vatIncludedCents: number;
  shippingAddress: AddressSnapshot;
  /** The invoice PDF to attach, as base64: queue data is JSON. */
  invoice?: { filename: string; pdfBase64: string };
}

/** The admin may ship without carrier or tracking number: both are free text and optional. */
export interface OrderShippedData extends OrderSummary {
  carrier: string | null;
  trackingNumber: string | null;
}

export interface RefundNoticeData extends OrderSummary {
  amountCents: number;
}

/** What goes into the `email` queue. The producer sends data; the worker renders it. */
export type EmailJob =
  | { template: 'EMAIL_VERIFICATION'; to: string; data: OtpData }
  | { template: 'PASSWORD_RESET'; to: string; data: OtpData }
  | { template: 'ORDER_CONFIRMATION'; to: string; data: OrderConfirmationData }
  | { template: 'ORDER_SHIPPED'; to: string; data: OrderShippedData }
  | { template: 'REFUND_NOTICE'; to: string; data: RefundNoticeData };

export interface RenderedEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}
