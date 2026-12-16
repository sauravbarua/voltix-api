import { Module } from '@nestjs/common';
import { LoggingModule } from './common/logging/logging.module';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { AssetsModule } from './infrastructure/assets/assets.module';
import { AssetsProcessor } from './infrastructure/assets/assets.processor';
import { HousekeepingProcessor } from './infrastructure/housekeeping/housekeeping.processor';
import { HousekeepingScheduler } from './infrastructure/housekeeping/housekeeping.scheduler';
import { EmailProcessor } from './infrastructure/mail/email.processor';
import { MailService, mailTransportProvider } from './infrastructure/mail/mail.service';
import { PaymentsModule } from './infrastructure/payments/payments.module';
import { QueuesModule } from './infrastructure/queues/queues.module';
import { GuestCartCleanup } from './modules/cart/guest-cart-cleanup.service';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OrderLifecycle } from './modules/orders/order-lifecycle';
import { OrdersProcessor } from './modules/orders/orders.processor';
import { ReconciliationService } from './modules/reconciliation/reconciliation.service';

/** The worker process: no HTTP, only the queue processors. Later phases add theirs here. */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    DatabaseModule,
    QueuesModule,
    InventoryModule,
    PaymentsModule,
    AssetsModule,
  ],
  providers: [
    AssetsProcessor,
    EmailProcessor,
    MailService,
    mailTransportProvider,
    GuestCartCleanup,
    HousekeepingProcessor,
    HousekeepingScheduler,
    OrderLifecycle,
    OrdersProcessor,
    ReconciliationService,
  ],
})
export class WorkerModule {}
