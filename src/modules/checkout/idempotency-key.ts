import { AppError } from '../../common/errors/app-error';

const MAX_KEY_LENGTH = 255;
// Visible ASCII only: no spaces, no control characters, nothing that needs escaping in a log line.
const VISIBLE_ASCII = /^[\x21-\x7e]+$/;

/** The `Idempotency-Key` header, or a 400 when it is missing or not usable. */
export function readIdempotencyKey(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  const key = value?.trim();
  if (!key) {
    throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 400, 'The Idempotency-Key header is required');
  }
  if (key.length > MAX_KEY_LENGTH || !VISIBLE_ASCII.test(key)) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `The Idempotency-Key must be 1 to ${MAX_KEY_LENGTH} visible ASCII characters`,
    );
  }
  return key;
}
