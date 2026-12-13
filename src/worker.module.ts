import { Module } from '@nestjs/common';
import { LoggingModule } from './common/logging/logging.module';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HousekeepingProcessor } from './infrastructure/housekeeping/housekeeping.processor';
import { HousekeepingScheduler } from './infrastructure/housekeeping/housekeeping.scheduler';
import { EmailProcessor } from './infrastructure/mail/email.processor';
import { MailService, mailTransportProvider } from './infrastructure/mail/mail.service';
import { QueuesModule } from './infrastructure/queues/queues.module';
import { GuestCartCleanup } from './modules/cart/guest-cart-cleanup.service';

/** The worker process: no HTTP, only the queue processors. Later phases add theirs here. */
@Module({
  imports: [AppConfigModule, LoggingModule, DatabaseModule, QueuesModule],
  providers: [
    EmailProcessor,
    MailService,
    mailTransportProvider,
    GuestCartCleanup,
    HousekeepingProcessor,
    HousekeepingScheduler,
  ],
})
export class WorkerModule {}
