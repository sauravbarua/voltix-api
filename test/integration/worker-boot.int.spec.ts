import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { QUEUE_NAMES } from '../../src/infrastructure/queues/queue-names';
import { WorkerModule } from '../../src/worker.module';
import { startTestRedis, type TestRedis } from '../helpers/test-redis';

const FIVE_MINUTES_MS = 300_000;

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

  // Scheduler ids are stable, so booting a second worker adds nothing. Which job is waiting right
  // now depends on timing, so the test reads the schedulers only.
  const registered = async (queue: Queue) =>
    (await queue.getJobSchedulers())
      .map((scheduler) => ({
        key: scheduler.key,
        every: scheduler.every,
        pattern: scheduler.pattern,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));

  it('starts, and registers each repeating job once however many times a worker starts', async () => {
    const expected = [
      { key: 'delete-expired-guest-carts', every: FIVE_MINUTES_MS },
      { key: 'expire-stale-orders', every: FIVE_MINUTES_MS },
      { key: 'reconcile-catalog-and-stock', pattern: '0 30 3 * * *' },
    ];

    const first = await bootWorker();
    expect(await registered(first.queue)).toEqual(expected);
    await first.worker.close();

    const second = await bootWorker();
    expect(await registered(second.queue)).toEqual(expected);
    await second.worker.close();
  });
});
