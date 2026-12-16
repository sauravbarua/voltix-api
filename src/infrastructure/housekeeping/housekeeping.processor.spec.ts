import type { Job } from 'bullmq';
import type { GuestCartCleanup } from '../../modules/cart/guest-cart-cleanup.service';
import type { OrderLifecycle } from '../../modules/orders/order-lifecycle';
import type { ReconciliationService } from '../../modules/reconciliation/reconciliation.service';
import { HOUSEKEEPING_JOBS } from './housekeeping-jobs';
import { HousekeepingProcessor } from './housekeeping.processor';

const job = (name: string) => ({ name }) as Job;

const processorWith = (
  guestCarts: object,
  orderLifecycle: object = {},
  reconciliation: object = {},
) =>
  new HousekeepingProcessor(
    guestCarts as GuestCartCleanup,
    orderLifecycle as OrderLifecycle,
    reconciliation as ReconciliationService,
  );

describe('HousekeepingProcessor', () => {
  it('runs the guest cart cleanup for its job', async () => {
    const deleteExpired = vi.fn().mockResolvedValue(3);
    const processor = processorWith({ deleteExpired });

    await processor.process(job(HOUSEKEEPING_JOBS.deleteExpiredGuestCarts));

    expect(deleteExpired).toHaveBeenCalledTimes(1);
  });

  it('expires the stale orders for its job', async () => {
    const expireStale = vi.fn().mockResolvedValue(2);
    const deleteExpired = vi.fn();
    const processor = processorWith({ deleteExpired }, { expireStale });

    await processor.process(job(HOUSEKEEPING_JOBS.expireStaleOrders));

    expect(expireStale).toHaveBeenCalledTimes(1);
    expect(deleteExpired).not.toHaveBeenCalled();
  });

  it('runs the reconciliation for its job', async () => {
    const run = vi.fn().mockResolvedValue({ pricesFixed: 1, ratingsFixed: 0, stockMismatches: 0 });
    const deleteExpired = vi.fn();
    const processor = processorWith({ deleteExpired }, {}, { run });

    await processor.process(job(HOUSEKEEPING_JOBS.reconcile));

    expect(run).toHaveBeenCalledTimes(1);
    expect(deleteExpired).not.toHaveBeenCalled();
  });

  it('fails on a job it does not know, so a typo is not silently dropped', async () => {
    const deleteExpired = vi.fn();
    const processor = processorWith({ deleteExpired });

    await expect(processor.process(job('no-such-job'))).rejects.toThrow(
      'Unknown housekeeping job: no-such-job',
    );
    expect(deleteExpired).not.toHaveBeenCalled();
  });

  it('lets a failing cleanup fail the job, so BullMQ retries it', async () => {
    const deleteExpired = vi.fn().mockRejectedValue(new Error('database down'));
    const processor = processorWith({ deleteExpired });

    await expect(processor.process(job(HOUSEKEEPING_JOBS.deleteExpiredGuestCarts))).rejects.toThrow(
      'database down',
    );
  });
});
