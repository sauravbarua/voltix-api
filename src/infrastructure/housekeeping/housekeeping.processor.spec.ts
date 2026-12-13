import type { Job } from 'bullmq';
import type { GuestCartCleanup } from '../../modules/cart/guest-cart-cleanup.service';
import { HOUSEKEEPING_JOBS } from './housekeeping-jobs';
import { HousekeepingProcessor } from './housekeeping.processor';

const job = (name: string) => ({ name }) as Job;

describe('HousekeepingProcessor', () => {
  it('runs the guest cart cleanup for its job', async () => {
    const deleteExpired = vi.fn().mockResolvedValue(3);
    const processor = new HousekeepingProcessor({ deleteExpired } as unknown as GuestCartCleanup);

    await processor.process(job(HOUSEKEEPING_JOBS.deleteExpiredGuestCarts));

    expect(deleteExpired).toHaveBeenCalledTimes(1);
  });

  it('fails on a job it does not know, so a typo is not silently dropped', async () => {
    const deleteExpired = vi.fn();
    const processor = new HousekeepingProcessor({ deleteExpired } as unknown as GuestCartCleanup);

    await expect(processor.process(job('no-such-job'))).rejects.toThrow(
      'Unknown housekeeping job: no-such-job',
    );
    expect(deleteExpired).not.toHaveBeenCalled();
  });

  it('lets a failing cleanup fail the job, so BullMQ retries it', async () => {
    const deleteExpired = vi.fn().mockRejectedValue(new Error('database down'));
    const processor = new HousekeepingProcessor({ deleteExpired } as unknown as GuestCartCleanup);

    await expect(processor.process(job(HOUSEKEEPING_JOBS.deleteExpiredGuestCarts))).rejects.toThrow(
      'database down',
    );
  });
});
