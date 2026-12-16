import type { Job } from 'bullmq';
import { AssetStorage } from './asset-storage';
import { AssetsProcessor } from './assets.processor';
import type { RemoveAssetJob } from './assets-jobs';

class RecordingStorage extends AssetStorage {
  removed: string[] = [];
  upload(): Promise<void> {
    return Promise.resolve();
  }
  remove(publicId: string): Promise<void> {
    this.removed.push(publicId);
    return Promise.resolve();
  }
}

const job = (name: string, publicId: string) =>
  ({ name, data: { publicId } }) as Job<RemoveAssetJob>;

describe('AssetsProcessor', () => {
  it('removes the image of a removal job', async () => {
    const storage = new RecordingStorage();

    await new AssetsProcessor(storage).process(job('remove', 'voltix/products/p/i'));

    expect(storage.removed).toEqual(['voltix/products/p/i']);
  });

  it('fails on a job it does not know, so it is not silently dropped', async () => {
    const storage = new RecordingStorage();

    await expect(new AssetsProcessor(storage).process(job('resize', 'x'))).rejects.toThrow(
      'Unknown assets job',
    );
    expect(storage.removed).toEqual([]);
  });
});
