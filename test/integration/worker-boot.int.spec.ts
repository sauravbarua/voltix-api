import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../../src/infrastructure/queues/queue-names';
import { WorkerModule } from '../../src/worker.module';
import { startTestRedis, type TestRedis } from '../helpers/test-redis';

describe('the worker module', () => {
  let redis: TestRedis;

  beforeAll(async () => {
    redis = await startTestRedis();
    Object.assign(process.env, {
      NODE_ENV: 'test',
      PORT: '4000',
      WEB_ORIGIN: 'http://localhost:3000',
      SWAGGER_ENABLED: 'false',
      // Nothing here queries the database, so a closed port is enough.
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:1/voltix',
      REDIS_URL: redis.url,
    });
  });
  afterAll(async () => {
    await redis?.stop();
  });

  async function bootWorker() {
    const worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    const queue = worker.get<Queue>(getQueueToken(QUEUE_NAMES.housekeeping), { strict: false });
    return { worker, queue };
  }

  // The pending jobs are not counted: the running worker consumes one and schedules the next,
  // so their number depends on timing. The scheduler is the thing that must exist once.
  it('starts, and registers the guest cart cleanup once however many times a worker starts', async () => {
    const first = await bootWorker();
    expect(await first.queue.getJobSchedulers()).toMatchObject([
      { key: 'delete-expired-guest-carts', every: 300_000 },
    ]);
    await first.worker.close();

    const second = await bootWorker();
    expect(await second.queue.getJobSchedulers()).toMatchObject([
      { key: 'delete-expired-guest-carts', every: 300_000 },
    ]);
    await second.worker.close();
  });
});
