import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ListOrdersQuery } from './list-orders.query';
import { OrderParams } from './order.params';
import type { Order } from './order.types';
import { type OrderPage, OrdersService } from './orders.service';

// Customers only: admins manage orders through /admin/orders (Phase 13). The user id always comes
// from the token. These answers hold personal data and are never cached.
@Roles('CUSTOMER')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListOrdersQuery): Promise<OrderPage> {
    return this.orders.list(user.id, query);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param() params: OrderParams): Promise<Order> {
    return this.orders.get(user.id, params.id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param() params: OrderParams): Promise<Order> {
    return this.orders.cancel(user.id, params.id);
  }
}
