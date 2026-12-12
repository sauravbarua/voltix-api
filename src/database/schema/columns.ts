import { timestamp, uuid } from 'drizzle-orm/pg-core';

export const id = uuid('id').primaryKey().defaultRandom();

export const instant = (name: string) => timestamp(name, { withTimezone: true });

export const createdAt = instant('created_at').notNull().defaultNow();

export const timestamps = {
  createdAt,
  updatedAt: instant('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
