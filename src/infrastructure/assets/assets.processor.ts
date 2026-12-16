import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QUEUE_NAMES } from '../queues/queue-names';
import { AssetStorage } from './asset-storage';
import { ASSET_JOBS, type RemoveAssetJob } from './assets-jobs';

@Processor(QUEUE_NAMES.assets)
export class AssetsProcessor extends WorkerHost {
  constructor(private readonly storage: AssetStorage) {
    super();
  }

  /** Idempotent: removing an image that is already gone succeeds, so a retry does no harm. */
  async process(job: Job<RemoveAssetJob>): Promise<void> {
    if (job.name !== ASSET_JOBS.remove) throw new Error(`Unknown assets job: ${job.name}`);
    await this.storage.remove(job.data.publicId);
  }
}
