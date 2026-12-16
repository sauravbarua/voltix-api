import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AssetStorage } from '../../src/infrastructure/assets/asset-storage';
import type { RemoveAssetJob } from '../../src/infrastructure/assets/assets-jobs';
import { QUEUE_NAMES } from '../../src/infrastructure/queues/queue-names';
import { AppError } from '../../src/common/errors/app-error';
import { withoutThrottling } from './no-throttle';
import { startTestApp, type TestApp } from './test-app';

/** Stands in for Cloudinary: remembers what was stored and removed, and never touches the network. */
export class FakeAssetStorage extends AssetStorage {
  readonly stored = new Map<string, Buffer>();
  readonly uploads: string[] = [];
  /** The next `upload` fails like a Cloudinary outage. */
  failNextUpload = false;

  upload(image: Buffer, publicId: string): Promise<void> {
    if (this.failNextUpload) {
      this.failNextUpload = false;
      return Promise.reject(
        new AppError('SERVICE_UNAVAILABLE', 502, 'The image could not be stored'),
      );
    }
    this.stored.set(publicId, image);
    this.uploads.push(publicId);
    return Promise.resolve();
  }

  remove(publicId: string): Promise<void> {
    this.stored.delete(publicId);
    return Promise.resolve();
  }
}

export interface AdminCatalogTestApp extends TestApp {
  storage: FakeAssetStorage;
}

/** The whole app with a fake image storage, and with the throttler off. */
export async function startAdminCatalogApp(): Promise<AdminCatalogTestApp> {
  const storage = new FakeAssetStorage();
  const testApp = await startTestApp((builder) =>
    withoutThrottling(builder.overrideProvider(AssetStorage).useValue(storage)),
  );
  return Object.assign(testApp, { storage });
}

/** The public ids waiting to be removed from the image storage. The e2e app has no worker. */
export async function queuedRemovals(app: INestApplication): Promise<string[]> {
  const queue = app.get<Queue<RemoveAssetJob>>(getQueueToken(QUEUE_NAMES.assets), {
    strict: false,
  });
  const jobs = await queue.getJobs(['waiting']);
  return jobs.map((job) => job.data.publicId);
}
