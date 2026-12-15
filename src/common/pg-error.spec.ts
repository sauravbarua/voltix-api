import { hasPgCode, PG_LOCK_NOT_AVAILABLE, PG_UNIQUE_VIOLATION } from './pg-error';

describe('hasPgCode', () => {
  it('finds the code on the error itself', () => {
    expect(hasPgCode({ code: PG_UNIQUE_VIOLATION }, PG_UNIQUE_VIOLATION)).toBe(true);
  });

  it('finds the code on the cause of a wrapped error', () => {
    const wrapped = new Error('Failed query', { cause: { code: PG_LOCK_NOT_AVAILABLE } });

    expect(hasPgCode(wrapped, PG_LOCK_NOT_AVAILABLE)).toBe(true);
  });

  it('is false for another code, a missing code and anything that is not an object', () => {
    expect(hasPgCode({ code: '23503' }, PG_UNIQUE_VIOLATION)).toBe(false);
    expect(hasPgCode(new Error('plain'), PG_UNIQUE_VIOLATION)).toBe(false);
    expect(hasPgCode(undefined, PG_UNIQUE_VIOLATION)).toBe(false);
    expect(hasPgCode('23505', PG_UNIQUE_VIOLATION)).toBe(false);
  });

  it('does not loop on a cause that points to itself', () => {
    const loop: { cause?: unknown } = {};
    loop.cause = loop;

    expect(hasPgCode(loop, PG_UNIQUE_VIOLATION)).toBe(false);
  });
});
