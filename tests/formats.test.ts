import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectFormat, loadDocument } from '../src/lib/formats';
import { parseDocx } from '../src/lib/formats/docx';
import { parseMarkdown } from '../src/lib/formats/markdown';
import { parseTxt } from '../src/lib/formats/txt';
import { flattenToc } from '../src/lib/toc';

const fixture = (name: string): File => {
  const bytes = readFileSync(resolve(process.cwd(), 'fixtures', name));
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], name, { lastModified: 1_700_000_000_000 });
};

describe('format detection', () => {
  it('maps extensions to formats', () => {
    expect(detectFormat(new File(['x'], 'book.PDF'))).toBe('pdf');
    expect(detectFormat(new File(['x'], 'doc.docx'))).toBe('docx');
    expect(detectFormat(new File(['x'], 'notes.md'))).toBe('md');
    expect(detectFormat(new File(['x'], 'notes.markdown'))).toBe('md');
    expect(detectFormat(new File(['x'], 'book.txt'))).toBe('txt');
    expect(detectFormat(new File(['x'], 'book.epub'))).toBeNull();
  });

  it('rejects unsupported formats with a readable message', async () => {
    await expect(loadDocument(new File(['x'], 'book.epub'))).rejects.toThrow(/не поддерживается/i);
  });
});

describe('Markdown reader', () => {
  it('extracts a clean heading tree with unique anchors and ignores code fences', async () => {
    const doc = await parseMarkdown(fixture('sample.md'));
    const labels = flattenToc(doc.toc).map((entry) => entry.label);

    expect(doc.format).toBe('md');
    expect(doc.title).toBe('Заметки о внимательном чтении');
    expect(doc.tocSource).toBe('headings');
    expect(labels).toContain('Часть I. Как устроен текст');
    expect(labels).toContain('Поиск по файлу');
    expect(labels.filter((label) => label === 'Абзац как единица внимания')).toHaveLength(2);
    expect(labels.some((label) => label.includes('блока кода'))).toBe(false);

    expect(doc.html).toContain('id="абзац-как-единица-внимания"');
    expect(doc.html).toContain('id="абзац-как-единица-внимания-2"');
    expect(doc.html).not.toContain('title: "Заметки');
    expect(doc.html).toContain('class="table-wrap"');
    expect(doc.html).toContain('<table>');
  });
});

describe('TXT reader', () => {
  it('decodes Windows-1251 and builds part/chapter hierarchy', async () => {
    const doc = await parseTxt(fixture('sample-1251.txt'));
    expect(doc.title).toBe('sample-1251');
    expect(doc.html).toContain('Внимание — редкий ресурс');
    expect(doc.toc.map((entry) => entry.label)).toEqual([
      'ЧАСТЬ ПЕРВАЯ. ВНИМАНИЕ',
      'ЧАСТЬ ВТОРАЯ. ПРАКТИКА',
    ]);
    expect(doc.toc[0].children.map((entry) => entry.label)).toEqual([
      'Глава 1. Начало',
      'Глава 2. Продолжение',
    ]);
    expect(doc.toc[1].children.map((entry) => entry.label)).toEqual([
      'Глава 3. Упражнения',
      'Глава 4. Итоги',
    ]);
    expect(doc.tocSource).toBe('headings');
  });

  it('reports no table of contents for plain text without headings', async () => {
    const doc = await parseTxt(fixture('plain.txt'));
    expect(doc.toc).toEqual([]);
    expect(doc.tocSource).toBe('none');
    expect(doc.html).toContain('Простой текст без глав и заголовков.');
  });

  it('throws for whitespace-only files', async () => {
    await expect(parseTxt(new File(['   \n\n '], 'empty.txt'))).rejects.toThrow(/пуст/i);
  });
});

describe('DOCX reader', () => {
  it('maps heading styles, custom styles and removes cached TOC entries', async () => {
    const doc = await parseDocx(fixture('sample.docx'));

    expect(doc.title).toBe('Устройство внимательного чтения');
    expect(doc.tocSource).toBe('headings');
    expect(doc.html).toContain('class="doc-title"');
    expect(doc.html).not.toContain('устаревшее');
    expect(doc.html).not.toContain('..........');

    const labels = flattenToc(doc.toc).map((entry) => entry.label);
    expect(labels).toEqual([
      'Введение',
      'Цели и принципы',
      'Пользовательский заголовок',
      'Поиск и навигация',
      'Поиск по документу',
      'Подсветка совпадений',
      'Особый раздел',
      'Заключение',
      'Сравнение форматов',
      'Шаги для проверки',
    ]);

    expect(doc.html).toMatch(/<h1 id="пользовательский-заголовок"[^>]*>Пользовательский заголовок<\/h1>/);
    expect(doc.html).toMatch(/<h2 id="особый-раздел"[^>]*>Особый раздел<\/h2>/);
    expect(doc.html).toMatch(/<h3 id="подсветка-совпадений"[^>]*>Подсветка совпадений<\/h3>/);
    expect(doc.html).toContain('<table>');
    expect(doc.html).toContain('class="table-wrap"');

    const searchAndNav = doc.toc.find((entry) => entry.label === 'Поиск и навигация');
    expect(searchAndNav?.children.map((entry) => entry.label)).toEqual([
      'Поиск по документу',
      'Особый раздел',
    ]);
    expect(searchAndNav?.children[0].children.map((entry) => entry.label)).toEqual(['Подсветка совпадений']);
  });

  it('reports a friendly error for a fake DOCX file', async () => {
    const fake = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])], 'fake.docx');
    await expect(parseDocx(fake)).rejects.toThrow(/DOCX/i);
  });
});
