/**
 * Walk a React element tree returned by calling a component as a function.
 * Child components are not rendered, so tests find them by element type and
 * read the props they would receive.
 */
export interface TreeElement {
  type: unknown;
  props: Record<string, unknown>;
}

function isElement(node: unknown): node is TreeElement {
  return (
    node !== null &&
    typeof node === 'object' &&
    'type' in node &&
    'props' in node &&
    node.props !== null &&
    typeof node.props === 'object'
  );
}

export function findAll(node: unknown, match: (element: TreeElement) => boolean): TreeElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!isElement(node)) return [];
  const self = match(node) ? [node] : [];
  return [...self, ...findAll(node.props.children, match)];
}

export function findByType(node: unknown, type: unknown): TreeElement[] {
  return findAll(node, (element) => element.type === type);
}

/** Every string rendered anywhere in the tree, joined, for copy assertions. */
export function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (!isElement(node)) return '';
  return textOf(node.props.children);
}
