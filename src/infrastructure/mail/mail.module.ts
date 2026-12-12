import { Module } from '@nestjs/common';
import { QueuesModule } from '../queues/queues.module';
import { EmailQueue } from './email.queue';

/** What the API imports to send an email: it only enqueues. The worker does the sending. */
@Module({
  imports: [QueuesModule],
  providers: [EmailQueue],
  exports: [EmailQueue],
})
export class MailModule {}
