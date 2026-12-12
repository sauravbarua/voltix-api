import type { CategoryRef } from '../catalog/catalog.types';

export interface CategoryRow {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  imagePublicId: string | null;
  position: number;
  isActive: boolean;
  updatedAt: Date;
}

// Real trees are at most 3 levels deep; the cap only protects against corrupt data.
const MAX_DEPTH = 10;

/**
 * The whole category table, indexed in memory (a few dozen rows).
 * A category is visible only when it and all its ancestors are active.
 */
export class CategoryIndex {
  private readonly byId = new Map<string, CategoryRow>();
  private readonly bySlug = new Map<string, CategoryRow>();
  private readonly childrenByParent = new Map<string, CategoryRow[]>();
  private readonly roots: CategoryRow[] = [];
  private readonly visible = new Set<string>();

  constructor(rows: CategoryRow[]) {
    const sorted = [...rows].sort(
      (a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr'),
    );
    for (const row of sorted) {
      this.byId.set(row.id, row);
      this.bySlug.set(row.slug, row);
    }
    for (const row of sorted) {
      if (row.parentId === null) {
        this.roots.push(row);
      } else {
        const siblings = this.childrenByParent.get(row.parentId) ?? [];
        siblings.push(row);
        this.childrenByParent.set(row.parentId, siblings);
      }
      if (this.ancestry(row).every((node) => node.isActive)) this.visible.add(row.id);
    }
  }

  isVisible(id: string): boolean {
    return this.visible.has(id);
  }

  findVisible(slug: string): CategoryRow | undefined {
    const row = this.bySlug.get(slug);
    return row && this.visible.has(row.id) ? row : undefined;
  }

  visibleRoots(): CategoryRow[] {
    return this.roots.filter((row) => this.visible.has(row.id));
  }

  visibleChildren(id: string): CategoryRow[] {
    return (this.childrenByParent.get(id) ?? []).filter((row) => this.visible.has(row.id));
  }

  visibleRows(): CategoryRow[] {
    return [...this.byId.values()].filter((row) => this.visible.has(row.id));
  }

  allVisibleIds(): string[] {
    return [...this.visible];
  }

  /** The category itself plus all its visible descendants. */
  subtreeIds(id: string): string[] {
    const ids: string[] = [];
    const pending = [id];
    for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
      ids.push(current);
      pending.push(...this.visibleChildren(current).map((child) => child.id));
    }
    return ids;
  }

  /** From the top-level category down to the category itself. */
  breadcrumb(id: string): CategoryRef[] {
    const row = this.byId.get(id);
    if (!row) return [];
    return this.ancestry(row).map(({ id: nodeId, name, slug }) => ({ id: nodeId, name, slug }));
  }

  private ancestry(row: CategoryRow): CategoryRow[] {
    const chain = [row];
    let parent = row.parentId === null ? undefined : this.byId.get(row.parentId);
    while (parent && chain.length < MAX_DEPTH) {
      chain.unshift(parent);
      parent = parent.parentId === null ? undefined : this.byId.get(parent.parentId);
    }
    return chain;
  }
}
