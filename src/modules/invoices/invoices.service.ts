import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orderItems, orders } from '../../database/schema';
import { buildInvoice, invoiceFilename } from './invoice';
import { renderInvoicePdf } from './invoice-pdf';

@Injectable()
export class InvoicesService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * The invoice of the customer's own order, once it has been paid. Another customer's order, an
   * unpaid one and a refunded one (it has no `paid_at`) all answer the same 404.
   */
  async forOrder(userId: string, orderId: string): Promise<{ filename: string; pdf: Buffer }> {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
    if (!order?.paidAt) throw AppError.notFound('Invoice not found');

    const items = await this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
    const invoice = buildInvoice({ ...order, paidAt: order.paidAt }, items);
    return { filename: invoiceFilename(invoice), pdf: renderInvoicePdf(invoice) };
  }
}
