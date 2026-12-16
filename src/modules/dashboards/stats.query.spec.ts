import { parisToday, shiftDay, statsQuerySchema } from './stats.query';

describe('parisToday', () => {
  it('uses the Paris calendar day, not the UTC one', () => {
    expect(parisToday(new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-29');
    expect(parisToday(new Date('2026-07-14T21:59:00Z'))).toBe('2026-07-14');
    expect(parisToday(new Date('2026-07-14T22:00:00Z'))).toBe('2026-07-15');
  });
});

describe('shiftDay', () => {
  it('moves across month, year and leap-day boundaries', () => {
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29');
    expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31');
  });
});

describe('statsQuerySchema', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes both days as they are', () => {
    expect(statsQuerySchema.parse({ from: '2026-03-01', to: '2026-03-31' })).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
    });
    expect(statsQuerySchema.parse({ from: '2026-03-01', to: '2026-03-01' })).toEqual({
      from: '2026-03-01',
      to: '2026-03-01',
    });
  });

  it('defaults to the last 30 days ending today in Paris', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T23:30:00Z'));

    expect(statsQuerySchema.parse({})).toEqual({ from: '2026-11-18', to: '2026-12-17' });
    expect(statsQuerySchema.parse({ to: '2026-03-31' })).toEqual({
      from: '2026-03-02',
      to: '2026-03-31',
    });
  });

  it('accepts a period of 366 days and refuses 367', () => {
    expect(statsQuerySchema.safeParse({ from: '2025-01-01', to: '2026-01-01' }).success).toBe(true);
    expect(statsQuerySchema.safeParse({ from: '2024-12-31', to: '2026-01-01' }).success).toBe(
      false,
    );
  });

  it.each([
    ['a start after the end', { from: '2026-03-02', to: '2026-03-01' }],
    ['a day that does not exist', { from: '2026-02-30', to: '2026-03-01' }],
    ['a month 13', { from: '2026-13-01', to: '2026-12-01' }],
    ['a date with a time', { from: '2026-03-01T00:00:00Z', to: '2026-03-02' }],
    ['a day written the French way', { from: '01/03/2026', to: '2026-03-02' }],
  ])('refuses %s', (_name, query) => {
    expect(statsQuerySchema.safeParse(query).success).toBe(false);
  });

  it('refuses a start after today when there is no end', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));

    expect(statsQuerySchema.safeParse({ from: '2026-12-20' }).success).toBe(false);
  });
});
