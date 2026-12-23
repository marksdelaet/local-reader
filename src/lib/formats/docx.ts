import { strFromU8, unzipSync } from 'fflate';
import { prepareHtml } from '../html';
import { stripExtension } from '../text';
import type { HtmlDocument, ProgressCallback } from '../types';
import { cleanDocumentTitle, createDocumentId } from './helpers';

interface StyleInfo {
  id: string;
  name: string;
  basedOn: string | null;
  outline: number | null;
}

interface DocxAnalysis {
  styleMap: string[];
  coreTitle: string | null;
}

interface MammothResult {
  value: string;
  messages: unknown[];
}

interface MammothConverter {
  convertToHtml: (
    input: { arrayBuffer: ArrayBuffer },
    options?: {
      styleMap?: string[];
      includeDefaultStyleMap?: boolean;
      includeEmbeddedStyleMap?: boolean;
      transformDocument?: (element: unknown) => unknown;
      convertImage?: unknown;
    },
  ) => Promise<MammothResult>;
}

function parseXml(xml: string): Document | null {
  if (!xml.trim()) return null;
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    return doc;
  } catch {
    return null;
  }
}

function directChild(element: Element, localName: string): Element | null {
  for (const child of Array.from(element.children)) {
    if (child.localName === localName) return child;
  }
  return null;
}

function wordAttribute(element: Element, localName: string): string | null {
  return element.getAttribute(`w:${localName}`) ?? element.getAttribute(localName);
}

function parseIntSafe(value: string | null): number | null {
  if (value == null || value.trim() === '') return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function headingLevelFromName(name: string): number | null {
  const match = /^(?:heading|заголовок)\s*([1-6])$/iu.exec(name.trim());
  return match ? Number(match[1]) : null;
}

function isTocStyleId(id: string): boolean {
  return /^TOC\d+$/i.test(id) || id.toLowerCase() === 'tocheading';
}

function analyzeDocx(zip: Uint8Array): DocxAnalysis {
  let hasDocument = false;
  const files = unzipSync(zip, {
    filter(file) {
      if (file.name === 'word/document.xml') {
        hasDocument = true;
        return false;
      }
      return file.name === 'word/styles.xml' || file.name === 'docProps/core.xml';
    },
  });

  if (!hasDocument) {
    throw new Error('Это не похоже на документ DOCX. Если файл создан в старом Word, сохраните его как .docx.');
  }

  let coreTitle: string | null = null;
  if (files['docProps/core.xml']) {
    const core = parseXml(strFromU8(files['docProps/core.xml']));
    if (core) {
      const titleNode =
        core.getElementsByTagName('dc:title')[0] ??
        Array.from(core.getElementsByTagName('*')).find((node) => node.localName === 'title');
      coreTitle = titleNode?.textContent?.trim() || null;
    }
  }

  const styles = new Map<string, StyleInfo>();
  if (files['word/styles.xml']) {
    const stylesDoc = parseXml(strFromU8(files['word/styles.xml']));
    if (stylesDoc) {
      for (const styleEl of Array.from(stylesDoc.getElementsByTagName('*'))) {
        if (styleEl.localName !== 'style') continue;
        if (wordAttribute(styleEl, 'type') !== 'paragraph') continue;
        const id = wordAttribute(styleEl, 'styleId');
        if (!id) continue;

        const nameEl = directChild(styleEl, 'name');
        const name = nameEl ? (wordAttribute(nameEl, 'val') ?? '') : '';
        const basedOnEl = directChild(styleEl, 'basedOn');
        const basedOn = basedOnEl ? wordAttribute(basedOnEl, 'val') : null;
        let outline: number | null = null;
        const pPr = directChild(styleEl, 'pPr');
        if (pPr) {
          const outlineEl = directChild(pPr, 'outlineLvl');
          if (outlineEl) outline = parseIntSafe(wordAttribute(outlineEl, 'val'));
        }
        styles.set(id, { id, name, basedOn, outline });
      }
    }
  }

  const levelCache = new Map<string, number | null>();
  const resolveLevel = (id: string, visiting = new Set<string>()): number | null => {
    if (levelCache.has(id)) return levelCache.get(id) ?? null;
    if (visiting.has(id)) return null;
    visiting.add(id);

    const style = styles.get(id);
    if (!style) {
      visiting.delete(id);
      levelCache.set(id, null);
      return null;
    }

    let level: number | null = null;
    if (style.outline !== null) {
      // An explicit outline level overrides the inherited one. 9 means body text.
      level = style.outline >= 0 && style.outline <= 5 ? style.outline + 1 : null;
    } else {
      level = headingLevelFromName(style.name);
      if (level == null) {
        const idMatch = /^Heading([1-6])$/i.exec(style.id);
        if (idMatch) level = Number(idMatch[1]);
      }
      if (level == null && style.basedOn) {
        level = resolveLevel(style.basedOn, visiting);
      }
    }

    visiting.delete(id);
    levelCache.set(id, level);
    return level;
  };

  const rules = new Set<string>();
  // The document title is displayed as a title, not as a chapter in the table of contents.
  rules.add("p[style-name='Title'] => p.doc-title:fresh");
  rules.add("p[style-name='Subtitle'] => p.doc-subtitle:fresh");
  rules.add('p.Title => p.doc-title:fresh');
  rules.add('p.Subtitle => p.doc-subtitle:fresh');

  for (const style of styles.values()) {
    if (isTocStyleId(style.id) || /^toc\s+heading$/i.test(style.name)) continue;
    if (/^(title|subtitle)$/i.test(style.id) || /^(title|subtitle)$/i.test(style.name)) continue;
    const level = resolveLevel(style.id);
    if (level == null) continue;

    if (style.name && !style.name.includes("'") && !style.name.includes('\n')) {
      rules.add(`p[style-name='${style.name}'] => h${level}:fresh`);
    }
    if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(style.id)) {
      rules.add(`p.${style.id} => h${level}:fresh`);
    }
  }

  return { styleMap: Array.from(rules), coreTitle };
}

function isCachedTocParagraph(element: unknown): boolean {
  if (!element || typeof element !== 'object') return false;
  const node = element as { type?: unknown; styleId?: unknown; styleName?: unknown };
  if (node.type !== 'paragraph') return false;
  const id = typeof node.styleId === 'string' ? node.styleId : '';
  const name = typeof node.styleName === 'string' ? node.styleName : '';
  return (
    /^TOC\d+$/i.test(id) ||
    /^toc\s*\d+$/i.test(name) ||
    id.toLowerCase() === 'tocheading' ||
    /^toc\s+heading$/i.test(name)
  );
}

/**
 * Removes paragraphs that belong to Word's cached TOC field. We build a live,
 * clickable table of contents from the actual headings instead of showing stale page numbers.
 */
function stripCachedToc(element: unknown): unknown {
  if (!element || typeof element !== 'object') return element;
  const node = element as { children?: unknown };
  if (Array.isArray(node.children)) {
    node.children = node.children
      .filter((child) => !isCachedTocParagraph(child))
      .map((child) => stripCachedToc(child));
  }
  return node;
}

export async function parseDocx(file: File, onProgress?: ProgressCallback): Promise<HtmlDocument> {
  onProgress?.({ label: 'Разбираю DOCX…' });
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length === 0) throw new Error('Файл пуст.');
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new Error('Не удалось открыть DOCX: файл повреждён или имеет другой формат.');
  }

  let analysis: DocxAnalysis;
  let mammoth: MammothConverter;
  try {
    analysis = analyzeDocx(bytes);
    const module = (await import('mammoth')) as unknown as { default?: MammothConverter } & MammothConverter;
    mammoth = module.default ?? module;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Это не похоже')) throw error;
    throw new Error('Не удалось открыть DOCX: файл повреждён или имеет другой формат.');
  }

  onProgress?.({ label: 'Формирую документ…' });

  let result: MammothResult;
  try {
    result = await mammoth.convertToHtml(
      { arrayBuffer: buffer },
      {
        styleMap: analysis.styleMap,
        includeDefaultStyleMap: true,
        includeEmbeddedStyleMap: true,
        transformDocument: stripCachedToc,
      },
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    if (/password|encrypted/i.test(detail)) {
      throw new Error('Документ защищён паролем. Снимите защиту и попробуйте снова.');
    }
    throw new Error('Не удалось прочитать документ DOCX. Возможно, файл повреждён.');
  }

  const prepared = prepareHtml(result.value);
  if (!prepared.html.trim()) {
    throw new Error('Документ пуст — в нём нет содержимого для чтения.');
  }

  const fallbackTitle = stripExtension(file.name) || 'Без названия';

  return {
    id: createDocumentId(file),
    kind: 'html',
    format: 'docx',
    title: cleanDocumentTitle(analysis.coreTitle, cleanDocumentTitle(fallbackTitle, 'Без названия')),
    fileName: file.name,
    fileSize: file.size,
    html: prepared.html,
    toc: prepared.toc,
    tocSource: prepared.toc.length > 0 ? 'headings' : 'none',
  };
}
