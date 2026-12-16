import { FileInterceptor } from '@nestjs/platform-express';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error';
import { detectImageType, MAX_IMAGE_BYTES } from '../../infrastructure/assets/image-type';

/**
 * The `multipart/form-data` of an image route: one `image` file in memory (at most 2 MB; a bigger
 * file is refused while it streams in) and the text field `data`. JSON routes keep the JSON parser.
 */
export const imageUpload = () =>
  FileInterceptor('image', {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 3, parts: 4 },
  });

/** What the image routes read from the uploaded file: only its bytes. */
export interface UploadedImage {
  buffer: Buffer;
}

/** The bytes of the uploaded image, once they are known to be a JPEG, PNG, WebP or AVIF image. */
export function readImage(file: UploadedImage | undefined): Buffer {
  if (!file) throw new AppError('VALIDATION_ERROR', 400, 'The image field is required');
  // The client's MIME type and file name prove nothing: the first bytes decide.
  if (!detectImageType(file.buffer)) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Only JPEG, PNG, WebP and AVIF images are accepted',
    );
  }
  return file.buffer;
}

/** The `data` text field is a JSON string: parse it, then validate it like any other body. */
export function parseData<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  let json: unknown;
  try {
    json = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'The data field must be valid JSON');
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return parsed.data;
  throw new AppError(
    'VALIDATION_ERROR',
    400,
    'Invalid data field',
    parsed.error.issues.map((issue) => ({
      path: ['data', ...issue.path].join('.'),
      message: issue.message,
    })),
  );
}
