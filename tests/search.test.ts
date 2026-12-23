import { describe, expect, it } from 'vitest';
import {
  buildHtmlSearchIndex,
  findMatches,
  htmlMatchRanges,
  normalizeQuery,
  pdfMatchRanges,
  type HtmlSearchMatch,
  type PdfPageSearchIndex,
  type PdfSearchMatch,
} from '../src/lib/search/engine';

function normalizeForPdf(text: string) {
  const spanForChar: number[] = [];
  const offsetForChar: number[] = [];
  let normalized = '';
  text.split('|').forEach((segment, span) => {
    for (let offset = 0; offset < segment.length; offset++) {
      const char = segment[offset].toLowerCase().replace(/ё/g, 'е');
      normalized += char;
      for (let i = 0; i < char.length; i++) {
        spanForChar.push(span);
        offsetForChar.push(offset);
      }
    }
  });
  return {
    text: normalized,
    spanForChar: Int32Array.from(spanForChar),
    offsetForChar: Int32Array.from(offsetForChar),
  };
}

describe('query normalization', () => {
  it('folds case and ё, collapses whitespace and trims', () => {
    expect(normalizeQuery('  ЁЖ   и  ЕЩЁ \n')).toBe('еж и еще');
    expect(normalizeQuery('   ')).toBe('');
  });
});

describe('HTML search index', () => {
  function setup(html: string) {
    const container = document.createElement('article');
    container.innerHTML = html;
    document.body.append(container);
    return container;
  }

  it('finds matches across inline tags and ignores case and ё/е differences', () => {
    const container = setup(
      '<p>Сло<b>во</b> и ещё   СЛОВО</p><p>Внимание к деталям. ВНИМАНИЕ!</p><blockquote>Цитата со словом</blockquote>',
    );
    const index = buildHtmlSearchIndex(container);
    const matches = findMatches(index, normalizeQuery('слово')) as HtmlSearchMatch[];

    expect(matches).toHaveLength(3);
    expect(matches[0]).toMatchObject({ kind: 'html', blockIndex: 0, start: 0 });
    expect(findMatches(index, normalizeQuery('еще'))).toHaveLength(1);
    expect(findMatches(index, normalizeQuery('внимание'))).toHaveLength(2);

    const firstRange = htmlMatchRanges(index.blocks[0], matches[0].start, matches[0].end, document);
    expect(firstRange.map((range) => range.toString())).toEqual(['Сло', 'во']);

    const secondRange = htmlMatchRanges(index.blocks[0], matches[1].start, matches[1].end, document);
    expect(secondRange.map((range) => range.toString())).toEqual(['СЛОВО']);

    container.remove();
  });

  it('never matches across separate blocks', () => {
    const container = setup('<p>конец</p><p>начало</p><ul><li>пункт</li></ul>');
    const index = buildHtmlSearchIndex(container);
    expect(index.blocks).toHaveLength(3);
    expect(findMatches(index, normalizeQuery('конец начало'))).toHaveLength(0);
    expect(findMatches(index, normalizeQuery('конец'))).toHaveLength(1);
    expect(findMatches(index, normalizeQuery('начало'))).toHaveLength(1);
    container.remove();
  });

  it('normalizes collapsed whitespace and maps ranges back to original text', () => {
    const container = setup('<p>слово   и\n ещё</p>');
    const index = buildHtmlSearchIndex(container);
    const matches = findMatches(index, normalizeQuery('слово и еще')) as HtmlSearchMatch[];
    expect(matches).toHaveLength(1);
    const range = htmlMatchRanges(index.blocks[0], matches[0].start, matches[0].end, document)[0];
    expect(range.toString().startsWith('слово')).toBe(true);
    expect(range.toString()).toContain('ещё');
    container.remove();
  });

  it('returns no matches for an empty query', () => {
    const container = setup('<p>Текст</p>');
    const index = buildHtmlSearchIndex(container);
    expect(findMatches(index, '')).toEqual([]);
    container.remove();
  });
});

describe('PDF match mapping', () => {
  const page: PdfPageSearchIndex = {
    pageIndex: 2,
    ...normalizeForPdf('привет |мир привет| ещё'),
    spanTopRatio: [0.1, 0.2, 0.3],
  };

  it('finds matches and computes their vertical position', () => {
    const matches = findMatches({ kind: 'pdf', pages: [page], hasText: true }, normalizeQuery('привет')) as PdfSearchMatch[];
    expect(matches).toHaveLength(2);
    expect(matches[0]).toMatchObject({ pageIndex: 2, topRatio: 0.1 });
    expect(matches[1].topRatio).toBeCloseTo(0.2);

    const spans = page.spanTopRatio.map((_, index) => {
      const span = document.createElement('span');
      span.textContent = ['привет ', 'мир привет', ' ещё'][index];
      return span;
    });

    const ranges = pdfMatchRanges(page, matches[1].start, matches[1].end, spans, document);
    expect(ranges.map((range) => range.toString())).toEqual(['привет']);

    const tail = findMatches({ kind: 'pdf', pages: [page], hasText: true }, normalizeQuery('привет еще')) as PdfSearchMatch[];
    expect(tail).toHaveLength(1);
    const tailRanges = pdfMatchRanges(page, tail[0].start, tail[0].end, spans, document);
    expect(tailRanges.map((range) => range.toString())).toEqual(['привет', ' ещё']);
  });
});
