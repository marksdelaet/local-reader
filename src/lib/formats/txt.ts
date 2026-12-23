import { prepareHtml } from '../html';
import { decodeText, escapeHtml, stripExtension } from '../text';
import type { HtmlDocument, ProgressCallback } from '../types';
import { cleanDocumentTitle, createDocumentId } from './helpers';

// Explicit, conservative chapter markers only. Ordinary prose never matches:
// after the keyword there must be either a number/numeral, a punctuation mark or the end of the line.
const HEADING_PATTERN =
  /^(глава|часть|том|книга|раздел|пролог|эпилог|введение|заключение|приложение|chapter|part|book|prologue|epilogue|introduction|conclusion|appendix)(?:\s+(?:\d+(?:[.,]\d+)*|[ivxlcdm]+|[а-яёa-z]+))?(?:\s*[.:)—–-]\s*.*|\s*)$/iu;

const TOP_WORDS = new Set(['часть', 'том', 'книга', 'раздел', 'part', 'book']);
const CHAPTER_WORDS = new Set(['глава', 'chapter']);

type HeadingRank = 'top' | 'chapter' | 'standalone';

function rankHeading(line: string): HeadingRank | null {
  if (line.length > 90) return null;
  const match = HEADING_PATTERN.exec(line);
  if (!match) return null;
  const keyword = match[1].toLowerCase();
  if (TOP_WORDS.has(keyword)) return 'top';
  if (CHAPTER_WORDS.has(keyword)) return 'chapter';
  return 'standalone';
}

/** Converts plain text into safe HTML, adding headings only for explicit chapter markers. */
export function textToHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const candidates = new Map<number, { rank: HeadingRank; text: string }>();

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) return;
    const rank = rankHeading(line);
    if (rank) candidates.set(index, { rank, text: line });
  });

  const hasTop = Array.from(candidates.values()).some((item) => item.rank === 'top');
  const chunks: string[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    chunks.push(`<p>${paragraph.map(escapeHtml).join('<br>')}</p>`);
    paragraph = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    const candidate = candidates.get(index);
    if (candidate) {
      flushParagraph();
      const level = candidate.rank === 'top' ? 1 : candidate.rank === 'chapter' && hasTop ? 2 : 1;
      chunks.push(`<h${level}>${escapeHtml(candidate.text)}</h${level}>`);
      return;
    }

    if (!line) {
      flushParagraph();
      return;
    }
    paragraph.push(line);
  });

  flushParagraph();
  return chunks.join('\n');
}

export async function parseTxt(file: File, onProgress?: ProgressCallback): Promise<HtmlDocument> {
  onProgress?.({ label: 'Читаю текст…' });
  const buffer = await file.arrayBuffer();
  const text = decodeText(buffer);
  if (!text.trim()) {
    throw new Error('Файл пуст — в нём нет текста для чтения.');
  }

  const prepared = prepareHtml(textToHtml(text));
  const fallbackTitle = stripExtension(file.name) || 'Без названия';

  return {
    id: createDocumentId(file),
    kind: 'html',
    format: 'txt',
    title: cleanDocumentTitle(fallbackTitle, 'Без названия'),
    fileName: file.name,
    fileSize: file.size,
    html: prepared.html,
    toc: prepared.toc,
    tocSource: prepared.toc.length > 0 ? 'headings' : 'none',
  };
}
