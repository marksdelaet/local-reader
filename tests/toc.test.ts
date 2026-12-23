import { describe, expect, it } from 'vitest';
import {
  buildTocTree,
  countTocEntries,
  findTocEntry,
  findTocPath,
  flattenToc,
  normalizeWhitespace,
  type FlatHeading,
} from '../src/lib/toc';

const heading = (id: string, level: number): FlatHeading => ({
  id,
  label: id,
  level,
  target: { type: 'anchor', anchorId: id },
});

describe('toc helpers', () => {
  it('builds a nested tree and tolerates skipped heading levels', () => {
    const toc = buildTocTree([
      heading('a', 1),
      heading('b', 3),
      heading('c', 3),
      heading('d', 2),
      heading('e', 1),
    ]);

    expect(toc.map((entry) => entry.id)).toEqual(['a', 'e']);
    expect(toc[0].children.map((entry) => entry.id)).toEqual(['b', 'c', 'd']);
    expect(flattenToc(toc).map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(countTocEntries(toc)).toBe(5);
  });

  it('finds entries and their ancestor path', () => {
    const toc = buildTocTree([heading('a', 1), heading('b', 2), heading('c', 2), heading('d', 1)]);
    expect(findTocEntry(toc, 'b')?.label).toBe('b');
    expect(findTocPath(toc, 'b').map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(findTocPath(toc, 'missing')).toEqual([]);
    expect(findTocEntry(toc, null)).toBeNull();
  });

  it('normalizes whitespace in labels', () => {
    expect(normalizeWhitespace('  Глава\n\t первая   ')).toBe('Глава первая');
  });
});
