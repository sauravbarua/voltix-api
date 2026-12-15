import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orderItems, orders, reviews } from '../../database/schema';
import { OrderLifecycle } from './order-lifecycle';
import type { Order } from './order.types';
import { toOrder } from './to-order';

export interface OrderPage {
  items: Order[];
  page: number;
  pageSize: number;
  total: number;
}

const orderNotFound = () => AppError.notFound('Order not found');

/** Reads are always scoped to the user: another customer's order looks like an order that does not exist. */
@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly lifecycle: OrderLifecycle,
  ) {}

  async list(userId: string, query: { page: number; pageSize: number }): Promise<OrderPage> {
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(orders).where(eq(orders.userId, userId)),
      this.db
        .select()
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: await this.build(userId, rows),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(userId: string, orderId: string): Promise<Order> {
    const [row] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
    if (!row) throw orderNotFound();
    return (await this.build(userId, [row]))[0];
  }

  async cancel(userId: string, orderId: string): Promise<Order> {
    // Also gives a 404 for someone else's order, before anything is changed.
    await this.get(userId, orderId);
    if (!(await this.lifecycle.cancel(orderId, userId))) {
      throw new AppError(
        'ORDER_NOT_CANCELLABLE',
        409,
        'Only an order waiting for payment can be cancelled',
      );
    }
    return this.get(userId, orderId);
  }

  private async build(userId: string, rows: (typeof orders.$inferSelect)[]): Promise<Order[]> {
    if (rows.length === 0) return [];
    const orderIds = rows.map((row) => row.id);
    const items = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
    const productIds = [...new Set(items.map((item) => item.productId))];
    const reviewed =
      productIds.length === 0
        ? []
        : await this.db
            .select({ productId: reviews.productId })
            .from(reviews)
            .where(and(eq(reviews.userId, userId), inArray(reviews.productId, productIds)));
    const reviewedIds = new Set(reviewed.map((review) => review.productId));
    return rows.map((row) =>
      toOrder(
        row,
        items.filter((item) => item.orderId === row.id),
        reviewedIds,
      ),
    );
  }
}
