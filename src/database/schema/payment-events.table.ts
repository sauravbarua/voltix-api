import { pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from './columns';

export const paymentEvents = pgTable('payment_events', {
  // The Stripe event id.
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  receivedAt: instant('received_at').notNull().defaultNow(),
  processedAt: instant('processed_at'),
  outcome: text('outcome'),
});
