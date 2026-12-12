import type { ImageRef } from './catalog.types';

export function toImageRef(publicId: string | null, alt: string): ImageRef | null {
  return publicId ? { publicId, alt } : null;
}
