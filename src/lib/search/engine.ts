import type { PDFDocumentProxy } from 'pdfjs-dist';
import { clamp } from '../text';

export interface HtmlBlockIndex {
  text: string;
  nodes: Text[];
  nodeForChar: Int32Array;
  offsetForChar: Int32Array;
}

export interface HtmlSearchIndex {
  kind: 'html';
  blocks: HtmlBlockIndex[];
}

export interface PdfPageSearchIndex {
  pageIndex: number;
  text: string;
  spanForChar: Int32Array;
  offsetForChar: Int32Array;
  /** Vertical position (0..1) of every non-empty text item on the page. */
  spanTopRatio: number[];
}

export interface PdfSearchIndex {
  kind: 'pdf';
  pages: PdfPageSearchIndex[];
  hasText: boolean;
}

export type SearchIndex = HtmlSearchIndex | PdfSearchIndex;

export interface HtmlSearchMatch {
  kind: 'html';
  blockIndex: number;
  start: number;
  end: number;
}

export interface PdfSearchMatch {
  kind: 'pdf';
  pageIndex: number;
  start: number;
  end: number;
  topRatio: number;
}

export type SearchMatch = HtmlSearchMatch | PdfSearchMatch;

interface NormalizedLocation {
  part: number;
  offset: number;
}

export function foldChar(char: string): string {
  return char.toLowerCase().replace(/ё/g, 'е');
}

class NormalizedCollector {
  private parts: string[] = [];
  private locations: NormalizedLocation[] = [];
  private pendingSpace: NormalizedLocation | null = null;
  private started = false;

  add(raw: string, part: number): void {
    for (let index = 0; index < raw.length; ) {
      const codePoint = raw.codePointAt(index);
      if (codePoint == null) break;
      const char = String.fromCodePoint(codePoint);
      const charLength = char.length;

      if (/\s/u.test(char)) {
        if (this.started && !this.pendingSpace) {
          this.pendingSpace = { part, offset: index };
        }
        index += charLength;
        continue;
      }

      if (this.pendingSpace) {
        this.parts.push(' ');
        this.locations.push(this.pendingSpace);
        this.pendingSpace = null;
      }

      this.started = true;
      const folded = foldChar(char);
      this.parts.push(folded);
      for (let i = 0; i < folded.length; i++) {
        this.locations.push({ part, offset: index });
      }
      index += charLength;
    }
  }

  separator(part: number, offset: number): void {
    if (this.started && !this.pendingSpace) {
      this.pendingSpace = { part, offset };
    }
  }

  finish(): { text: string; locations: NormalizedLocation[] } {
    return { text: this.parts.join(''), locations: this.locations };
  }
}

/** Case-insensitive, whitespace-collapsed query normalization (ё is equivalent to е). */
export function normalizeQuery(query: string): string {
  const collector = new NormalizedCollector();
  collector.add(query, 0);
  return collector.finish().text;
}

const BLOCK_SELECTOR =
  'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, dt, dd, figcaption, caption, summary';

/**
 * Builds a compact text index for an HTML document. Each block (paragraph, heading, cell…)
 * is indexed separately, so matches never jump across unrelated blocks. Matches inside
 * a block span inline formatting (bold, links, italics) and map back to exact DOM offsets.
 */
export function buildHtmlSearchIndex(container: HTMLElement): HtmlSearchIndex {
  const ownerDocument = container.ownerDocument;
  const walker = ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const blocks: HtmlBlockIndex[] = [];

  let currentRoot: Element | null = null;
  let currentNodes: Text[] = [];
  let currentCollector: NormalizedCollector | null = null;

  const flush = () => {
    if (!currentCollector || currentNodes.length === 0) {
      currentNodes = [];
      currentCollector = null;
      return;
    }
    const { text, locations } = currentCollector.finish();
    if (text) {
      const nodeForChar = new Int32Array(locations.length);
      const offsetForChar = new Int32Array(locations.length);
      for (let i = 0; i < locations.length; i++) {
        nodeForChar[i] = locations[i].part;
        offsetForChar[i] = locations[i].offset;
      }
      blocks.push({ text, nodes: currentNodes, nodeForChar, offsetForChar });
    }
    currentNodes = [];
    currentCollector = null;
  };

  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (parent && !parent.closest('script, style, noscript, template')) {
      const raw = textNode.data;
      if (raw.length > 0) {
        const root = parent.closest(BLOCK_SELECTOR) ?? container;
        if (!(root === container && raw.trim() === '')) {
          if (root !== currentRoot) {
            flush();
            currentRoot = root;
            currentNodes = [];
            currentCollector = new NormalizedCollector();
          }
          if (currentCollector) {
            currentCollector.add(raw, currentNodes.length);
            currentNodes.push(textNode);
          }
        }
      }
    }
    node = walker.nextNode();
  }
  flush();

  return { kind: 'html', blocks };
}

/**
 * Indexes one PDF page. Part numbers correspond to non-empty text items in DOM order,
 * matching the spans rendered by PDF.js TextLayer.
 */
export async function buildPdfPageSearchIndex(
  pdf: PDFDocumentProxy,
  pageIndex: number,
): Promise<PdfPageSearchIndex> {
  const page = await pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent({
    includeMarkedContent: true,
    disableNormalization: true,
  } as Parameters<typeof page.getTextContent>[0]);

  const collector = new NormalizedCollector();
  const spanTopRatio: number[] = [];
  let spanIndex = 0;

  for (const rawItem of content.items) {
    const item = rawItem as unknown as {
      str?: unknown;
      hasEOL?: boolean;
      transform?: number[];
    };
    if (typeof item.str !== 'string' || item.str.length === 0) continue;

    const span = spanIndex;
    spanIndex += 1;

    let topRatio = 0;
    if (Array.isArray(item.transform) && viewport.height > 0) {
      const [, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      if (Number.isFinite(y)) topRatio = clamp(y / viewport.height, 0, 0.99);
    }
    spanTopRatio.push(topRatio);

    collector.add(item.str, span);
    if (item.hasEOL) collector.separator(span, item.str.length);
  }

  const { text, locations } = collector.finish();
  const spanForChar = new Int32Array(locations.length);
  const offsetForChar = new Int32Array(locations.length);
  for (let i = 0; i < locations.length; i++) {
    spanForChar[i] = locations[i].part;
    offsetForChar[i] = locations[i].offset;
  }

  return { pageIndex, text, spanForChar, offsetForChar, spanTopRatio };
}

/** Returns all non-overlapping matches in document order. */
export function findMatches(index: SearchIndex, normalizedQuery: string): SearchMatch[] {
  if (!normalizedQuery) return [];
  const matches: SearchMatch[] = [];

  if (index.kind === 'html') {
    for (let blockIndex = 0; blockIndex < index.blocks.length; blockIndex++) {
      const block = index.blocks[blockIndex];
      let from = 0;
      while (from <= block.text.length - normalizedQuery.length) {
        const position = block.text.indexOf(normalizedQuery, from);
        if (position === -1) break;
        matches.push({
          kind: 'html',
          blockIndex,
          start: position,
          end: position + normalizedQuery.length,
        });
        from = position + normalizedQuery.length;
      }
    }
  } else {
    for (const page of index.pages) {
      let from = 0;
      while (from <= page.text.length - normalizedQuery.length) {
        const position = page.text.indexOf(normalizedQuery, from);
        if (position === -1) break;
        const span = page.spanForChar[position] ?? 0;
        matches.push({
          kind: 'pdf',
          pageIndex: page.pageIndex,
          start: position,
          end: position + normalizedQuery.length,
          topRatio: page.spanTopRatio[span] ?? 0,
        });
        from = position + normalizedQuery.length;
      }
    }
  }

  return matches;
}

/** Converts a match inside an HTML block into DOM Ranges (one per text node involved). */
export function htmlMatchRanges(block: HtmlBlockIndex, start: number, end: number, doc: Document): Range[] {
  const ranges: Range[] = [];
  let index = start;
  while (index < end) {
    const nodeIndex = block.nodeForChar[index];
    let groupEnd = index + 1;
    while (groupEnd < end && block.nodeForChar[groupEnd] === nodeIndex) groupEnd += 1;

    const textNode = block.nodes[nodeIndex];
    if (textNode) {
      const rawStart = block.offsetForChar[index];
      let rawEnd: number;
      if (groupEnd < block.text.length && block.nodeForChar[groupEnd] === nodeIndex) {
        rawEnd = block.offsetForChar[groupEnd];
      } else {
        rawEnd = textNode.data.length;
      }
      if (rawEnd > rawStart) {
        const range = doc.createRange();
        range.setStart(textNode, Math.min(rawStart, textNode.data.length));
        range.setEnd(textNode, Math.min(rawEnd, textNode.data.length));
        ranges.push(range);
      }
    }
    index = groupEnd;
  }
  return ranges;
}

/**
 * Converts a PDF match into Ranges over the spans of a rendered PDF.js text layer.
 * `spans` is the list of span[role=presentation] elements in DOM order.
 */
export function pdfMatchRanges(
  page: PdfPageSearchIndex,
  start: number,
  end: number,
  spans: HTMLElement[],
  doc: Document,
): Range[] {
  const ranges: Range[] = [];
  let index = start;
  while (index < end) {
    const spanIndex = page.spanForChar[index];
    let groupEnd = index + 1;
    while (groupEnd < end && page.spanForChar[groupEnd] === spanIndex) groupEnd += 1;

    const span = spans[spanIndex];
    if (span) {
      const rawStart = page.offsetForChar[index];
      let rawEnd: number;
      if (groupEnd < page.text.length && page.spanForChar[groupEnd] === spanIndex) {
        rawEnd = page.offsetForChar[groupEnd];
      } else {
        const textNode = span.firstChild;
        rawEnd = textNode && textNode.nodeType === Node.TEXT_NODE ? textNode.nodeValue?.length ?? 0 : 0;
      }
      const textNode = span.firstChild;
      if (textNode && textNode.nodeType === Node.TEXT_NODE) {
        const length = textNode.nodeValue?.length ?? 0;
        const clampedStart = Math.min(rawStart, length);
        const clampedEnd = Math.min(rawEnd, length);
        if (clampedEnd > clampedStart) {
          const range = doc.createRange();
          range.setStart(textNode, clampedStart);
          range.setEnd(textNode, clampedEnd);
          ranges.push(range);
        }
      }
    }
    index = groupEnd;
  }
  return ranges;
}
