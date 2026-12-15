import { Module } from '@nestjs/common';
import { MailModule } from '../../infrastructure/mail/mail.module';
import { PaymentsModule } from '../../infrastructure/payments/payments.module';
import { QueuesModule } from '../../infrastructure/queues/queues.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrderLifecycle } from './order-lifecycle';
import { OrderPayments } from './order-payments.service';
import { OrdersController } from './orders.controller';
import { OrdersQueue } from './orders.queue';
import { OrdersService } from './orders.service';

@Module({
  imports: [InventoryModule, MailModule, PaymentsModule, QueuesModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderLifecycle, OrderPayments, OrdersQueue],
  exports: [OrdersService, OrderLifecycle, OrderPayments, OrdersQueue],
})
export class OrdersModule {}
