import { slugify } from '../../common/text/slugify';
import { conflict, invalid } from './or-conflict';

/** `base`, then `base-2`, `base-3`…: the first slug nobody uses. */
export async function firstFreeSlug(
  name: string,
  isTaken: (slug: string) => Promise<boolean>,
): Promise<string> {
  const base = slugify(name);
  if (base === '') throw invalid('The name must contain letters or digits');
  for (let suffix = 1; suffix <= 50; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    if (!(await isTaken(candidate))) return candidate;
  }
  throw conflict('No free slug for this name: give one');
}
