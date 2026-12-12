import { normalizeText } from '../../common/text/normalize';

/** Names that contain the query, prefix matches first, then alphabetical. */
export function rankByName<T extends { name: string }>(
  items: T[],
  query: string,
  limit: number,
): T[] {
  const needle = normalizeText(query);
  if (needle === '') return [];
  return items
    .map((item) => ({ item, name: normalizeText(item.name) }))
    .filter(({ name }) => name.includes(needle))
    .sort(
      (a, b) =>
        Number(b.name.startsWith(needle)) - Number(a.name.startsWith(needle)) ||
        a.name.localeCompare(b.name, 'fr'),
    )
    .slice(0, limit)
    .map(({ item }) => item);
}
