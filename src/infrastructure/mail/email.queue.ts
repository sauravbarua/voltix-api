import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queue-names';
import type { EmailJob } from './email-job';

const TEN_MINUTES_SECONDS = 10 * 60;
const ONE_DAY_SECONDS = 24 * 60 * 60;

/**
 * The producer side of the `email` queue. Call it only after the database commit that made
 * the email necessary, never inside the transaction.
 */
@Injectable()
export class EmailQueue {
  constructor(@InjectQueue(QUEUE_NAMES.email) private readonly queue: Queue<EmailJob>) {}

  /**
   * `dedupeKey` makes the call idempotent: while a job with the same key exists in the queue
   * (until ten minutes after it completes), a second call is ignored. It must not contain `:`.
   */
  async enqueue(job: EmailJob, dedupeKey?: string): Promise<void> {
    await this.queue.add(job.template, job, {
      ...(dedupeKey ? { jobId: dedupeKey } : {}),
      // The job data holds one-time codes, so it is not kept for long: as long as a code is valid
      // after success, a day after failure.
      removeOnComplete: { age: TEN_MINUTES_SECONDS },
      removeOnFail: { age: ONE_DAY_SECONDS },
    });
  }
}
