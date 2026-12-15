import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QUEUE_NAMES } from '../../infrastructure/queues/queue-names';
import { OrderLifecycle } from './order-lifecycle';
import { type ExpireOrderJob, ORDERS_JOBS } from './orders-jobs';

@Processor(QUEUE_NAMES.orders)
export class OrdersProcessor extends WorkerHost {
  constructor(private readonly lifecycle: OrderLifecycle) {
    super();
  }

  /** Expiring is a conditional update, so a retry or an order that was paid in the meantime does no harm. */
  async process(job: Job<ExpireOrderJob>): Promise<void> {
    switch (job.name) {
      case ORDERS_JOBS.expireOrder:
        await this.lifecycle.expire(job.data.orderId);
        return;
      default:
        throw new Error(`Unknown orders job: ${job.name}`);
    }
  }
}
