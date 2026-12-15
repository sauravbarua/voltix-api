import { sql } from 'drizzle-orm';

/**
 * The SQL that gives an order its number: `VX-2026-000123`, the year in the business time zone
 * and the next value of the database sequence padded to 6 digits. Computed by the INSERT itself,
 * so two orders can never get the same number, and a rolled-back checkout only leaves a gap.
 * A sequence value past 6 digits is kept whole rather than cut.
 */
export const nextOrderNumber = sql`(
  select 'VX-' || to_char(now() at time zone 'Europe/Paris', 'YYYY') || '-' ||
         case when n < 1000000 then lpad(n::text, 6, '0') else n::text end
  from (select nextval('order_number_seq') as n) as next_value
)`;
