import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { AppConfig } from '../../config/app.config';
import { QUEUE_NAMES } from '../queues/queue-names';
import type { EmailJob } from './email-job';
import { MailService } from './mail.service';
import { renderEmail } from './render-email';

const CONCURRENCY = 5;

@Processor(QUEUE_NAMES.email, { concurrency: CONCURRENCY })
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailProcessor.name);

  constructor(
    private readonly mail: MailService,
    private readonly config: AppConfig,
  ) {
    super();
  }

  /** Throwing makes BullMQ retry the job with backoff. */
  async process(job: Job<EmailJob>): Promise<void> {
    await this.mail.send(renderEmail(job.data, this.config.webOrigin));
  }

  // Logs the template and the attempt, never the recipient or the data.
  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailJob> | undefined, error: Error): void {
    const attempt = `${job?.attemptsMade ?? '?'}/${job?.opts.attempts ?? '?'}`;
    this.logger.error(
      `Email job ${job?.id ?? '?'} (${job?.data.template ?? '?'}) failed, attempt ${attempt}: ${error.message}`,
    );
  }
}
