/** Names of the repeatable jobs of the `housekeeping` queue. Later phases add theirs here. */
export const HOUSEKEEPING_JOBS = {
  deleteExpiredGuestCarts: 'delete-expired-guest-carts',
  expireStaleOrders: 'expire-stale-orders',
} as const;

export const FIVE_MINUTES_MS = 5 * 60 * 1000;
