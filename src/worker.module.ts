import { Module } from '@nestjs/common';
import { LoggingModule } from './common/logging/logging.module';
import { AppConfigModule } from './config/config.module';
import { EmailProcessor } from './infrastructure/mail/email.processor';
import { MailService, mailTransportProvider } from './infrastructure/mail/mail.service';
import { QueuesModule } from './infrastructure/queues/queues.module';

/** The worker process: no HTTP, only the queue processors. Later phases add theirs here. */
@Module({
  imports: [AppConfigModule, LoggingModule, QueuesModule],
  providers: [EmailProcessor, MailService, mailTransportProvider],
})
export class WorkerModule {}
