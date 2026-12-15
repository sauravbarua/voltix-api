import { AppError } from '../../common/errors/app-error';
import { readIdempotencyKey } from './idempotency-key';

const codeOf = (action: () => unknown): string | undefined => {
  try {
    action();
  } catch (error) {
    return error instanceof AppError ? error.code : 'NOT_AN_APP_ERROR';
  }
  return undefined;
};

describe('readIdempotencyKey', () => {
  it('returns the key, trimmed', () => {
    expect(readIdempotencyKey('  3f6c1a52-9f0e-4a43-8d6e-0a1b2c3d4e5f ')).toBe(
      '3f6c1a52-9f0e-4a43-8d6e-0a1b2c3d4e5f',
    );
  });

  it('takes the first value when the header is repeated', () => {
    expect(readIdempotencyKey(['first', 'second'])).toBe('first');
  });

  it.each([undefined, '', '   ', []])('asks for the header when it is %j', (header) => {
    expect(codeOf(() => readIdempotencyKey(header as string | undefined))).toBe(
      'IDEMPOTENCY_KEY_REQUIRED',
    );
  });

  it('accepts 255 characters and refuses 256', () => {
    expect(readIdempotencyKey('k'.repeat(255))).toHaveLength(255);
    expect(codeOf(() => readIdempotencyKey('k'.repeat(256)))).toBe('VALIDATION_ERROR');
  });

  it.each(['has space', 'tab\there', 'accent-é', 'new\nline'])('refuses %j', (key) => {
    expect(codeOf(() => readIdempotencyKey(key))).toBe('VALIDATION_ERROR');
  });
});
