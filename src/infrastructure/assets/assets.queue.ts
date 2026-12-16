import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queue-names';
import { ASSET_JOBS, type RemoveAssetJob } from './assets-jobs';

/** The producer side of the `assets` queue. Call it only after the commit that dropped the reference. */
@Injectable()
export class AssetsQueue {
  private readonly logger = new Logger(AssetsQueue.name);

  constructor(@InjectQueue(QUEUE_NAMES.assets) private readonly queue: Queue<RemoveAssetJob>) {}

  /**
   * Removing an image twice is harmless, so there is no dedupe key. The row is already gone and a
   * failing queue must not undo that: a leftover image costs storage, not correctness, so it is logged.
   */
  async enqueueRemoval(publicId: string): Promise<void> {
    try {
      await this.queue.add(ASSET_JOBS.remove, { publicId });
    } catch (error) {
      this.logger.error(
        `Could not queue the removal of ${publicId}: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
  }
}
