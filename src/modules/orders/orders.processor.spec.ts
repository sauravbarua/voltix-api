import type { Job } from 'bullmq';
import type { ExpireOrderJob } from './orders-jobs';
import type { OrderLifecycle } from './order-lifecycle';
import { ORDERS_JOBS } from './orders-jobs';
import { OrdersProcessor } from './orders.processor';

const job = (name: string, data: object = {}) => ({ name, data }) as unknown as Job<ExpireOrderJob>;

describe('OrdersProcessor', () => {
  it('expires the order named in the job', async () => {
    const expire = vi.fn().mockResolvedValue(true);
    const processor = new OrdersProcessor({ expire } as unknown as OrderLifecycle);

    await processor.process(job(ORDERS_JOBS.expireOrder, { orderId: 'order-1' }));

    expect(expire).toHaveBeenCalledExactlyOnceWith('order-1');
  });

  it('does not fail when the order was already paid or cancelled', async () => {
    const processor = new OrdersProcessor({
      expire: vi.fn().mockResolvedValue(false),
    } as unknown as OrderLifecycle);

    await expect(
      processor.process(job(ORDERS_JOBS.expireOrder, { orderId: 'order-1' })),
    ).resolves.toBeUndefined();
  });

  it('fails on a job it does not know, so a typo is not silently dropped', async () => {
    const expire = vi.fn();
    const processor = new OrdersProcessor({ expire } as unknown as OrderLifecycle);

    await expect(processor.process(job('no-such-job'))).rejects.toThrow(
      'Unknown orders job: no-such-job',
    );
    expect(expire).not.toHaveBeenCalled();
  });

  it('lets a failing expiry fail the job, so BullMQ retries it', async () => {
    const processor = new OrdersProcessor({
      expire: vi.fn().mockRejectedValue(new Error('database down')),
    } as unknown as OrderLifecycle);

    await expect(
      processor.process(job(ORDERS_JOBS.expireOrder, { orderId: 'order-1' })),
    ).rejects.toThrow('database down');
  });
});
