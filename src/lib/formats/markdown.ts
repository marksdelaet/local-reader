import { prepareHtml } from '../html';
import { decodeText, stripExtension } from '../text';
import type { HtmlDocument, ProgressCallback } from '../types';
import { cleanDocumentTitle, createDocumentId } from './helpers';

interface FrontMatter {
  title: string | null;
  body: string;
}

function parseFrontMatter(source: string): FrontMatter {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!normalized.startsWith('---\n')) return { title: null, body: normalized };

  const lines = normalized.split('\n');
  let closing = -1;
  for (let i = 1; i < Math.min(lines.length, 120); i++) {
    if (/^(---|\.\.\.)\s*$/.test(lines[i])) {
      closing = i;
      break;
    }
  }
  if (closing === -1) return { title: null, body: normalized };

  let title: string | null = null;
  for (const line of lines.slice(1, closing)) {
    const match = /^title\s*:\s*(.+?)\s*$/i.exec(line);
    if (match) {
      title = match[1].replace(/^(['"])(.*)\1$/, '$2').trim() || null;
      break;
    }
  }

  return { title, body: lines.slice(closing + 1).join('\n') };
}

export async function parseMarkdown(file: File, onProgress?: ProgressCallback): Promise<HtmlDocument> {
  onProgress?.({ label: 'Разбираю Markdown…' });
  const source = decodeText(await file.arrayBuffer());
  const { title: frontMatterTitle, body } = parseFrontMatter(source);
  if (!body.trim()) {
    throw new Error('Файл пуст — в нём нет текста для чтения.');
  }

  const [{ default: MarkdownIt }] = await Promise.all([import('markdown-it')]);
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
  });

  const rendered = md.render(body);
  const prepared = prepareHtml(rendered);
  const fallbackTitle = stripExtension(file.name) || 'Без названия';

  return {
    id: createDocumentId(file),
    kind: 'html',
    format: 'md',
    title: cleanDocumentTitle(frontMatterTitle, cleanDocumentTitle(fallbackTitle, 'Без названия')),
    fileName: file.name,
    fileSize: file.size,
    html: prepared.html,
    toc: prepared.toc,
    tocSource: prepared.toc.length > 0 ? 'headings' : 'none',
  };
}
