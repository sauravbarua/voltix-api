import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const DEFAULT_RANGE_DAYS = 30;
export const MAX_RANGE_DAYS = 366;
const DAY_MS = 86_400_000;

export interface StatsRange {
  /** First day, inclusive, `YYYY-MM-DD` in Europe/Paris. */
  from: string;
  /** Last day, inclusive. */
  to: string;
}

const parisDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's calendar day in the business time zone. */
export function parisToday(now: Date = new Date()): string {
  const part = (type: string) =>
    parisDay.formatToParts(now).find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** `2026-02-30` has the right shape and is not a day. */
const isRealDay = (day: string) => {
  const start = dayStart(day);
  return !Number.isNaN(start) && new Date(start).toISOString().startsWith(day);
};

export const shiftDay = (day: string, days: number) =>
  new Date(dayStart(day) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => (dayStart(to) - dayStart(from)) / DAY_MS;

const dayField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Days are Paris calendar days. Without `to` the period ends today, without `from` it covers 30 days. */
export const statsQuerySchema = z
  .object({ from: dayField.optional(), to: dayField.optional() })
  .transform((query, context): StatsRange => {
    const refuse = (path: 'from' | 'to', message: string) => {
      context.addIssue({ code: 'custom', path: [path], message });
      return z.NEVER;
    };
    if (query.from !== undefined && !isRealDay(query.from))
      return refuse('from', 'Not a calendar day');
    if (query.to !== undefined && !isRealDay(query.to)) return refuse('to', 'Not a calendar day');

    const to = query.to ?? parisToday();
    const from = query.from ?? shiftDay(to, 1 - DEFAULT_RANGE_DAYS);
    if (from > to) return refuse('from', '`from` must not be after `to`');
    if (daysBetween(from, to) >= MAX_RANGE_DAYS)
      return refuse('from', `The period is at most ${MAX_RANGE_DAYS} days`);
    return { from, to };
  });

export class StatsQuery extends createZodDto(statsQuerySchema) {}
