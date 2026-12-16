import { AppError } from '../../common/errors/app-error';
import { hasPgCode, PG_UNIQUE_VIOLATION } from '../../common/pg-error';

/** Runs the work and turns a duplicate (name, slug, SKU, EAN) into a 409 instead of a 500. */
export async function orConflict<T>(message: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (hasPgCode(error, PG_UNIQUE_VIOLATION)) throw new AppError('CONFLICT', 409, message);
    throw error;
  }
}

export const conflict = (message: string): AppError => new AppError('CONFLICT', 409, message);
export const invalid = (message: string, details?: unknown): AppError =>
  new AppError('VALIDATION_ERROR', 400, message, details);
