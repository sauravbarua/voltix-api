import { conflict, invalid } from './or-conflict';

export const MAX_CATEGORY_DEPTH = 3;

export interface TreeNode {
  id: string;
  parentId: string | null;
}

const byId = (nodes: TreeNode[]) => new Map(nodes.map((node) => [node.id, node]));

/** 1 for a top-level category. */
export function depthOf(nodes: TreeNode[], id: string): number {
  const index = byId(nodes);
  let depth = 0;
  for (
    let current = index.get(id);
    current && depth <= nodes.length;
    current = current.parentId ? index.get(current.parentId) : undefined
  ) {
    depth += 1;
  }
  return depth;
}

/** 1 for a category without children. */
function heightOf(nodes: TreeNode[], id: string): number {
  const children = nodes.filter((node) => node.parentId === id);
  return 1 + Math.max(0, ...children.map((child) => heightOf(nodes, child.id)));
}

function isInside(nodes: TreeNode[], id: string, ancestorId: string): boolean {
  const index = byId(nodes);
  for (
    let current = index.get(id);
    current;
    current = current.parentId ? index.get(current.parentId) : undefined
  ) {
    if (current.id === ancestorId) return true;
  }
  return false;
}

/**
 * Whether `categoryId` (undefined for a category that does not exist yet) may sit under `parentId`:
 * the parent exists, the category does not end up inside itself, and the tree stays 3 levels deep.
 */
export function checkParent(
  nodes: TreeNode[],
  categoryId: string | undefined,
  parentId: string | null,
): void {
  if (parentId === null) return;
  if (!nodes.some((node) => node.id === parentId))
    throw invalid('The parent category does not exist');
  if (categoryId && isInside(nodes, parentId, categoryId))
    throw conflict('A category cannot be moved inside itself');
  const below = categoryId ? heightOf(nodes, categoryId) : 1;
  if (depthOf(nodes, parentId) + below > MAX_CATEGORY_DEPTH) {
    throw conflict(`Categories are at most ${MAX_CATEGORY_DEPTH} levels deep`);
  }
}
