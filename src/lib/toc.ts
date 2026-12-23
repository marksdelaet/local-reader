export type TocTarget =
  | { type: 'anchor'; anchorId: string }
  | { type: 'pdf'; pageIndex: number; topRatio: number | null };

export interface TocEntry {
  id: string;
  label: string;
  level: number;
  target: TocTarget | null;
  children: TocEntry[];
}

export type TocSource = 'headings' | 'outline' | 'pages' | 'none';

export interface FlatHeading {
  id: string;
  label: string;
  level: number;
  target: TocTarget;
}

export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Builds a nested tree from a flat list of headings, tolerating skipped levels. */
export function buildTocTree(headings: FlatHeading[]): TocEntry[] {
  const roots: TocEntry[] = [];
  const stack: TocEntry[] = [];

  for (const heading of headings) {
    const node: TocEntry = {
      id: heading.id,
      label: heading.label,
      level: heading.level,
      target: heading.target,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) {
      stack.pop();
    }

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }

  return roots;
}

/** Depth-first list in document order. */
export function flattenToc(entries: TocEntry[]): TocEntry[] {
  const result: TocEntry[] = [];
  const visit = (items: TocEntry[]) => {
    for (const item of items) {
      result.push(item);
      if (item.children.length > 0) visit(item.children);
    }
  };
  visit(entries);
  return result;
}

export function countTocEntries(entries: TocEntry[]): number {
  let count = 0;
  for (const entry of entries) {
    count += 1 + countTocEntries(entry.children);
  }
  return count;
}

export function findTocEntry(entries: TocEntry[], id: string | null): TocEntry | null {
  if (!id) return null;
  for (const entry of entries) {
    if (entry.id === id) return entry;
    const nested = findTocEntry(entry.children, id);
    if (nested) return nested;
  }
  return null;
}

/** Ancestor chain (root → entry) for the given id. */
export function findTocPath(entries: TocEntry[], id: string | null): TocEntry[] {
  if (!id) return [];
  for (const entry of entries) {
    if (entry.id === id) return [entry];
    const nested = findTocPath(entry.children, id);
    if (nested.length > 0) return [entry, ...nested];
  }
  return [];
}
