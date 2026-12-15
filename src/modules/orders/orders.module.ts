import { Module } from '@nestjs/common';
import { MailModule } from '../../infrastructure/mail/mail.module';
import { PaymentsModule } from '../../infrastructure/payments/payments.module';
import { QueuesModule } from '../../infrastructure/queues/queues.module';
import { InventoryModule } from '../inventory/inventory.module';
import { FulfilmentService } from './fulfilment.service';
import { OrderLifecycle } from './order-lifecycle';
import { OrderPayments } from './order-payments.service';
import { OrdersAdminController } from './orders-admin.controller';
import { OrdersAdminService } from './orders-admin.service';
import { OrdersController } from './orders.controller';
import { OrdersQueue } from './orders.queue';
import { OrdersService } from './orders.service';

@Module({
  imports: [InventoryModule, MailModule, PaymentsModule, QueuesModule],
  controllers: [OrdersController, OrdersAdminController],
  providers: [
    OrdersService,
    OrdersAdminService,
    FulfilmentService,
    OrderLifecycle,
    OrderPayments,
    OrdersQueue,
  ],
  exports: [OrdersService, OrderLifecycle, OrderPayments, OrdersQueue],
})
export class OrdersModule {}
