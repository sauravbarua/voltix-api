import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { GuestCartCleanup } from '../../modules/cart/guest-cart-cleanup.service';
import { OrderLifecycle } from '../../modules/orders/order-lifecycle';
import { ReconciliationService } from '../../modules/reconciliation/reconciliation.service';
import { QUEUE_NAMES } from '../queues/queue-names';
import { HOUSEKEEPING_JOBS } from './housekeeping-jobs';

@Processor(QUEUE_NAMES.housekeeping)
export class HousekeepingProcessor extends WorkerHost {
  private readonly logger = new Logger(HousekeepingProcessor.name);

  constructor(
    private readonly guestCarts: GuestCartCleanup,
    private readonly orderLifecycle: OrderLifecycle,
    private readonly reconciliation: ReconciliationService,
  ) {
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
      case HOUSEKEEPING_JOBS.expireStaleOrders: {
        const expired = await this.orderLifecycle.expireStale();
        if (expired > 0) this.logger.log(`Expired ${expired} stale order(s)`);
        return;
      }
      case HOUSEKEEPING_JOBS.reconcile: {
        const report = await this.reconciliation.run();
        this.logger.log(
          `Reconciliation: ${report.pricesFixed} price(s) and ${report.ratingsFixed} rating(s) fixed, ${report.stockMismatches} stock mismatch(es)`,
        );
        return;
      }
      default:
        throw new Error(`Unknown housekeeping job: ${job.name}`);
    }
  }
}
