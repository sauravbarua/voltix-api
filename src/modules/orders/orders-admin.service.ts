import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orderItems, orders, users } from '../../database/schema';
import type { AdminOrder, AdminOrderPage } from './admin-order.types';
import type { AdminOrdersQuery } from './admin-orders.query';
import { toOrder } from './to-order';

/** `%`, `_` and the escape character itself would otherwise act as wildcards inside the search. */
function containsPattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, '\\$&')}%`;
}

/** What an admin reads. Never scoped to a user, and never changes an order: see FulfilmentService. */
@Injectable()
export class OrdersAdminService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(query: AdminOrdersQuery): Promise<AdminOrderPage> {
    const pattern = query.search ? containsPattern(query.search) : undefined;
    const where = and(
      query.status ? eq(orders.status, query.status) : undefined,
      pattern ? or(ilike(orders.number, pattern), ilike(orders.email, pattern)) : undefined,
    );
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(orders).where(where),
      this.db
        .select({
          id: orders.id,
          number: orders.number,
          status: orders.status,
          email: orders.email,
          firstName: users.firstName,
          lastName: users.lastName,
          itemCount: sql<number>`(select coalesce(sum(order_items.quantity), 0)::int from order_items where order_items.order_id = orders.id)`,
          totalCents: orders.totalCents,
          createdAt: orders.createdAt,
          paidAt: orders.paidAt,
          shippedAt: orders.shippedAt,
          deliveredAt: orders.deliveredAt,
        })
        .from(orders)
        .innerJoin(users, eq(users.id, orders.userId))
        .where(where)
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        email: row.email,
        customerName: `${row.firstName} ${row.lastName}`,
        itemCount: row.itemCount,
        totalCents: row.totalCents,
        createdAt: row.createdAt.toISOString(),
        paidAt: row.paidAt?.toISOString() ?? null,
        shippedAt: row.shippedAt?.toISOString() ?? null,
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(orderId: string): Promise<AdminOrder> {
    const [found] = await this.db
      .select({
        order: orders,
        customer: { id: users.id, firstName: users.firstName, lastName: users.lastName },
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(eq(orders.id, orderId));
    if (!found) throw AppError.notFound('Order not found');
    const items = await this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

    const order = toOrder(found.order, items, new Set());
    return {
      ...order,
      // Reviewing and cancelling are the customer's actions: an admin has neither.
      items: order.items.map((item) => ({ ...item, canReview: false })),
      canCancel: false,
      email: found.order.email,
      customer: found.customer,
    };
  }
}
