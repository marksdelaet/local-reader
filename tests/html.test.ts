import { describe, expect, it } from 'vitest';
import { prepareHtml, slugifyHeading } from '../src/lib/html';

describe('slugifyHeading', () => {
  it('keeps Cyrillic letters and produces readable anchors', () => {
    expect(slugifyHeading('  Часть I. Как устроен текст? ')).toBe('часть-i-как-устроен-текст');
    expect(slugifyHeading('Ёлка, ещё раз!')).toBe('ёлка-ещё-раз');
    expect(slugifyHeading('***')).toBe('section');
  });
});

describe('prepareHtml', () => {
  it('assigns unique anchors and builds a nested table of contents', () => {
    const prepared = prepareHtml(
      '<h2>Привет, мир!</h2><p>Текст</p><h2>Привет, мир!</h2><h3>Ещё</h3><h4>Глубже</h4>',
    );

    expect(prepared.html).toContain('id="привет-мир"');
    expect(prepared.html).toContain('id="привет-мир-2"');
    expect(prepared.toc.map((entry) => entry.label)).toEqual(['Привет, мир!', 'Привет, мир!']);
    expect(prepared.toc[1].children[0].label).toBe('Ещё');
    expect(prepared.toc[1].children[0].children[0].label).toBe('Глубже');
    expect(prepared.toc[0].target).toEqual({ type: 'anchor', anchorId: 'привет-мир' });
  });

  it('sanitizes active content and inline styles', () => {
    const prepared = prepareHtml(
      '<script>alert(1)</script><img src="x" onerror="alert(2)"><p style="color:red" onclick="evil()">Текст</p><iframe src="https://example.com"></iframe>',
    );
    expect(prepared.html).not.toContain('<script');
    expect(prepared.html).not.toContain('onerror');
    expect(prepared.html).not.toContain('onclick');
    expect(prepared.html).not.toContain('style=');
    expect(prepared.html).not.toContain('<iframe');
    expect(prepared.html).toContain('Текст');
  });

  it('keeps existing unique IDs and avoids collisions with other elements', () => {
    const prepared = prepareHtml(
      '<p id="intro">Сноска</p><h2 id="intro">Заголовок</h2><h2 id="kept">Свой якорь</h2>',
    );
    expect(prepared.html).toContain('<h2 id="заголовок" data-toc-heading="true">Заголовок</h2>');
    expect(prepared.html).toContain('id="kept"');
    expect(prepared.html.match(/id="intro"/g)).toHaveLength(1);
    expect(prepared.toc.map((entry) => entry.id)).toEqual(['toc-заголовок', 'toc-kept']);
  });

  it('wraps tables, marks external links and optimizes images', () => {
    const prepared = prepareHtml(
      '<table><tr><td>1</td></tr></table><a href="https://example.com">Сайт</a><a href="#note">Сноска</a><img src="data:image/png;base64,AAAA">',
    );
    expect(prepared.html).toContain('<div class="table-wrap"><table>');
    expect(prepared.html).toContain('target="_blank"');
    expect(prepared.html).toContain('rel="noopener noreferrer"');
    expect(prepared.html).toContain('class="internal-link"');
    expect(prepared.html).toContain('loading="lazy"');
    expect(prepared.html).toContain('referrerpolicy="no-referrer"');
  });

  it('removes empty paragraphs and skips headings without text', () => {
    const prepared = prepareHtml('<p></p><p><br></p><p>&nbsp;</p><h2> </h2><p>Живой абзац</p>');
    expect(prepared.html).not.toContain('<p></p>');
    expect(prepared.toc).toHaveLength(0);
    expect(prepared.html).toContain('Живой абзац');
  });
});
