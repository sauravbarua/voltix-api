import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { GuestCartCleanup } from '../../modules/cart/guest-cart-cleanup.service';
import { QUEUE_NAMES } from '../queues/queue-names';
import { HOUSEKEEPING_JOBS } from './housekeeping-jobs';

@Processor(QUEUE_NAMES.housekeeping)
export class HousekeepingProcessor extends WorkerHost {
  private readonly logger = new Logger(HousekeepingProcessor.name);

  constructor(private readonly guestCarts: GuestCartCleanup) {
    super();
  }

  /** Every job is idempotent, so a retry or a second run does no harm. */
  async process(job: Job): Promise<void> {
    switch (job.name) {
      case HOUSEKEEPING_JOBS.deleteExpiredGuestCarts: {
        const deleted = await this.guestCarts.deleteExpired();
        if (deleted > 0) this.logger.log(`Deleted ${deleted} expired guest cart(s)`);
        return;
      }
      default:
        throw new Error(`Unknown housekeeping job: ${job.name}`);
    }
  }
}
