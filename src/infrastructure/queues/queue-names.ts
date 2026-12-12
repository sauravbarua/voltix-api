export const QUEUE_NAMES = {
  email: 'email',
  orders: 'orders',
  housekeeping: 'housekeeping',
  assets: 'assets',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
