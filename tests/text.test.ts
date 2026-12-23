import { describe, expect, it } from 'vitest';
import { textToHtml } from '../src/lib/formats/txt';
import { decodeText, escapeHtml, stripExtension } from '../src/lib/text';

function utf16le(text: string, bom = true): ArrayBuffer {
  const bytes = [ ...(bom ? [0xff, 0xfe] : []) ];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes.push(code & 0xff, code >> 8);
  }
  return new Uint8Array(bytes).buffer;
}

function utf16be(text: string, bom = true): ArrayBuffer {
  const bytes = [ ...(bom ? [0xfe, 0xff] : []) ];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes.push(code >> 8, code & 0xff);
  }
  return new Uint8Array(bytes).buffer;
}

describe('decodeText', () => {
  it('decodes UTF-8 with and without BOM', () => {
    const text = 'Привет, читатель!';
    const plain = new TextEncoder().encode(text);
    expect(decodeText(plain.buffer)).toBe(text);
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...plain]);
    expect(decodeText(withBom.buffer)).toBe(text);
  });

  it('decodes UTF-16 LE/BE with BOM', () => {
    expect(decodeText(utf16le('Текст'))).toBe('Текст');
    expect(decodeText(utf16be('Текст'))).toBe('Текст');
  });

  it('detects BOM-less UTF-16 by zero-byte pattern', () => {
    expect(decodeText(utf16le('BOM-less text', false))).toBe('BOM-less text');
    expect(decodeText(utf16be('BOM-less text', false))).toBe('BOM-less text');
  });

  it('falls back to Windows-1251 for legacy Russian files', () => {
    // "Привет" in Windows-1251.
    const bytes = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(decodeText(bytes.buffer)).toBe('Привет');
  });
});

describe('plain text chapter detection', () => {
  it('recognizes parts, chapters and front matter and builds hierarchy', () => {
    const html = textToHtml('Часть первая. Начало\n\nТекст первой части.\n\nГлава 1. Первая\n\nАбзац.\n\nГлава 2. Вторая\n\nЕщё абзац.\n\nЧасть вторая. Финал\n\nИтог.');
    expect(html).toContain('<h1>Часть первая. Начало</h1>');
    expect(html).toContain('<h2>Глава 1. Первая</h2>');
    expect(html).toContain('<h2>Глава 2. Вторая</h2>');
    expect(html).toContain('<h1>Часть вторая. Финал</h1>');
    expect(html).toContain('<p>Текст первой части.</p>');
  });

  it('promotes chapters to top level when there are no parts', () => {
    const html = textToHtml('Глава 1. Один\n\nПервый абзац.\n\nChapter 2: Two\n\nSecond paragraph.');
    expect(html).toContain('<h1>Глава 1. Один</h1>');
    expect(html).toContain('<h1>Chapter 2: Two</h1>');
  });

  it('does not mistake ordinary prose starting with chapter-like words for headings', () => {
    const html = textToHtml('Глава была длинной и интересной.\n\nКнига 1 была прочитана за вечер.\n\nЧасть текста потерялась.');
    expect(html).not.toMatch(/<h[1-6]>/);
    expect(html).toContain('<p>Глава была длинной и интересной.</p>');
  });

  it('escapes HTML from plain text files', () => {
    const html = textToHtml('<script>alert(1)</script>\n\nОбычный текст & ещё.');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Обычный текст &amp; ещё.');
  });
});

describe('small text utilities', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  });

  it('strips only the final extension', () => {
    expect(stripExtension('book.final.md')).toBe('book.final');
    expect(stripExtension('.hidden')).toBe('.hidden');
    expect(stripExtension('README')).toBe('README');
  });
});
