import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../../infrastructure/queues/queue-names';
import { type ExpireOrderJob, ORDERS_JOBS } from './orders-jobs';

const ONE_HOUR_SECONDS = 60 * 60;

/** The producer side of the `orders` queue. Call it only after the commit that created the order. */
@Injectable()
export class OrdersQueue {
  private readonly logger = new Logger(OrdersQueue.name);

  constructor(@InjectQueue(QUEUE_NAMES.orders) private readonly queue: Queue<ExpireOrderJob>) {}

  /**
   * Expires the order when its time is up. Best effort on purpose: if Redis is down the order is
   * already saved, and the housekeeping sweep expires it a few minutes late instead.
   * The job id has no `:` (BullMQ refuses it) and makes a second call for the same order a no-op.
   */
  async scheduleExpiry(orderId: string, expiresAt: Date): Promise<void> {
    try {
      await this.queue.add(
        ORDERS_JOBS.expireOrder,
        { orderId },
        {
          jobId: `expire-order-${orderId}`,
          delay: Math.max(0, expiresAt.getTime() - Date.now()),
          removeOnComplete: { age: ONE_HOUR_SECONDS },
        },
      );
    } catch (error) {
      this.logger.warn(
        `Could not schedule the expiry of order ${orderId}: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }
}
