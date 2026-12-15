import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AdminOrder, AdminOrderPage } from './admin-order.types';
import { AdminOrdersQuery } from './admin-orders.query';
import { FulfilmentService } from './fulfilment.service';
import { OrderParams } from './order.params';
import { OrdersAdminService } from './orders-admin.service';
import { ShipOrderBody } from './ship-order.body';

// Admins only. These answers hold personal data and are never cached.
@Roles('ADMIN')
@Controller('admin/orders')
export class OrdersAdminController {
  constructor(
    private readonly orders: OrdersAdminService,
    private readonly fulfilment: FulfilmentService,
  ) {}

  @Get()
  list(@Query() query: AdminOrdersQuery): Promise<AdminOrderPage> {
    return this.orders.list(query);
  }

  @Get(':id')
  get(@Param() params: OrderParams): Promise<AdminOrder> {
    return this.orders.get(params.id);
  }

  @Post(':id/ship')
  @HttpCode(200)
  ship(@Param() params: OrderParams, @Body() body: ShipOrderBody): Promise<AdminOrder> {
    return this.fulfilment.ship(params.id, body);
  }

  @Post(':id/deliver')
  @HttpCode(200)
  deliver(@Param() params: OrderParams): Promise<AdminOrder> {
    return this.fulfilment.deliver(params.id);
  }
}
