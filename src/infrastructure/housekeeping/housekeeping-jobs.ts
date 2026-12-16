/** Names of the repeatable jobs of the `housekeeping` queue. Later phases add theirs here. */
export const HOUSEKEEPING_JOBS = {
  deleteExpiredGuestCarts: 'delete-expired-guest-carts',
  expireStaleOrders: 'expire-stale-orders',
  reconcile: 'reconcile-catalog-and-stock',
} as const;

export const FIVE_MINUTES_MS = 5 * 60 * 1000;

/** 03:30 Paris time: after the evening orders, before the morning ones. Six fields: seconds first. */
export const NIGHTLY_PATTERN = '0 30 3 * * *';

type Repeat = { every: number } | { pattern: string; tz: string };

/** When each job runs. The scheduler reads this, so a new job cannot be left without a schedule. */
export const HOUSEKEEPING_SCHEDULES: Record<
  (typeof HOUSEKEEPING_JOBS)[keyof typeof HOUSEKEEPING_JOBS],
  Repeat
> = {
  [HOUSEKEEPING_JOBS.deleteExpiredGuestCarts]: { every: FIVE_MINUTES_MS },
  [HOUSEKEEPING_JOBS.expireStaleOrders]: { every: FIVE_MINUTES_MS },
  [HOUSEKEEPING_JOBS.reconcile]: { pattern: NIGHTLY_PATTERN, tz: 'Europe/Paris' },
};
