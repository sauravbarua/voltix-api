import { Module } from '@nestjs/common';
import { PaymentsModule } from '../../infrastructure/payments/payments.module';
import { QueuesModule } from '../../infrastructure/queues/queues.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrderLifecycle } from './order-lifecycle';
import { OrdersController } from './orders.controller';
import { OrdersQueue } from './orders.queue';
import { OrdersService } from './orders.service';

@Module({
  imports: [InventoryModule, PaymentsModule, QueuesModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderLifecycle, OrdersQueue],
  exports: [OrdersService, OrderLifecycle, OrdersQueue],
})
export class OrdersModule {}
