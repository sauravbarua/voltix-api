import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orders, users } from '../../database/schema';
import { EmailQueue } from '../../infrastructure/mail/email.queue';
import type { AdminOrder } from './admin-order.types';
import type { OrderStatus } from './order.types';
import { OrdersAdminService } from './orders-admin.service';
import type { ShipOrderBody } from './ship-order.body';

/**
 * PAID → SHIPPED → DELIVERED. Each step is one conditional update, so two admins (or a double
 * click) racing on the same order end the same way: one wins, the others get a 409.
 */
@Injectable()
export class FulfilmentService {
  private readonly logger = new Logger(FulfilmentService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly emails: EmailQueue,
    private readonly admin: OrdersAdminService,
  ) {}

  async ship(orderId: string, input: ShipOrderBody): Promise<AdminOrder> {
    const now = new Date();
    const [shipped] = await this.db
      .update(orders)
      .set({
        status: 'SHIPPED',
        shippedAt: now,
        carrier: input.carrier ?? null,
        trackingNumber: input.trackingNumber ?? null,
        updatedAt: now,
      })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'PAID')))
      .returning({
        id: orders.id,
        number: orders.number,
        email: orders.email,
        userId: orders.userId,
      });
    if (!shipped) throw await this.refusal(orderId, 'PAID', 'shipped');

    await this.sendShipped(shipped, input);
    return this.admin.get(orderId);
  }

  async deliver(orderId: string): Promise<AdminOrder> {
    const now = new Date();
    const [delivered] = await this.db
      .update(orders)
      .set({ status: 'DELIVERED', deliveredAt: now, updatedAt: now })
      .where(and(eq(orders.id, orderId), eq(orders.status, 'SHIPPED')))
      .returning({ id: orders.id });
    if (!delivered) throw await this.refusal(orderId, 'SHIPPED', 'delivered');
    return this.admin.get(orderId);
  }

  /** The update matched nothing: either there is no such order, or it is not in the expected status. */
  private async refusal(orderId: string, expected: OrderStatus, verb: string): Promise<AppError> {
    const [order] = await this.db
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return AppError.notFound('Order not found');
    return new AppError(
      'INVALID_ORDER_TRANSITION',
      409,
      `Only an order in ${expected} can be ${verb} (this one is ${order.status})`,
    );
  }

  /**
   * The order is already shipped and committed, and nobody can ship it a second time, so a failing
   * queue is logged, not retried.
   */
  private async sendShipped(
    order: { id: string; number: string; email: string; userId: string },
    input: ShipOrderBody,
  ): Promise<void> {
    try {
      const [user] = await this.db
        .select({ firstName: users.firstName })
        .from(users)
        .where(eq(users.id, order.userId));
      if (!user) return;
      await this.emails.enqueue(
        {
          template: 'ORDER_SHIPPED',
          to: order.email,
          data: {
            firstName: user.firstName,
            orderId: order.id,
            orderNumber: order.number,
            carrier: input.carrier ?? null,
            trackingNumber: input.trackingNumber ?? null,
          },
        },
        `order-shipped-${order.id}`,
      );
    } catch (error) {
      this.logger.error(
        `Could not queue ORDER_SHIPPED (${order.id}): ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }
}
