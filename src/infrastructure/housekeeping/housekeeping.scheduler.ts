import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queue-names';
import { FIVE_MINUTES_MS, HOUSEKEEPING_JOBS } from './housekeeping-jobs';

/**
 * Registers the repeating jobs when the worker starts. The scheduler id is the job name, and an
 * upsert with the same id changes nothing, so restarting or running several workers is safe.
 */
@Injectable()
export class HousekeepingScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(QUEUE_NAMES.housekeeping) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    for (const name of Object.values(HOUSEKEEPING_JOBS)) {
      await this.queue.upsertJobScheduler(name, { every: FIVE_MINUTES_MS }, { name });
    }
  }
}
