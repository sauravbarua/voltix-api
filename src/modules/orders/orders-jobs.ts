/** Names of the jobs of the `orders` queue. Later phases add theirs here. */
export const ORDERS_JOBS = {
  expireOrder: 'expire-order',
} as const;

export interface ExpireOrderJob {
  orderId: string;
}
