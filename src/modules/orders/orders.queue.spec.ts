import type { Queue } from 'bullmq';
import type { ExpireOrderJob } from './orders-jobs';
import { OrdersQueue } from './orders.queue';

describe('OrdersQueue', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('schedules the expiry for the order time, under a job id that has no colon', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T10:00:00Z') });
    const add = vi.fn().mockResolvedValue(undefined);

    await new OrdersQueue({ add } as unknown as Queue<ExpireOrderJob>).scheduleExpiry(
      'order-1',
      new Date('2026-12-15T10:30:00Z'),
    );

    expect(add).toHaveBeenCalledWith(
      'expire-order',
      { orderId: 'order-1' },
      expect.objectContaining({ jobId: 'expire-order-order-1', delay: 30 * 60 * 1000 }),
    );
  });

  it('never delays by a negative time', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T10:00:00Z') });
    const add = vi.fn().mockResolvedValue(undefined);

    await new OrdersQueue({ add } as unknown as Queue<ExpireOrderJob>).scheduleExpiry(
      'order-1',
      new Date('2026-12-15T09:00:00Z'),
    );

    expect(add).toHaveBeenCalledWith(
      'expire-order',
      expect.anything(),
      expect.objectContaining({ delay: 0 }),
    );
  });

  it('does not fail the checkout when Redis is down: the sweep expires the order instead', async () => {
    const add = vi.fn().mockRejectedValue(new Error('connection refused'));

    await expect(
      new OrdersQueue({ add } as unknown as Queue<ExpireOrderJob>).scheduleExpiry(
        'order-1',
        new Date(),
      ),
    ).resolves.toBeUndefined();
  });
});
