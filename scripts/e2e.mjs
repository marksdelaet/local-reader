#!/usr/bin/env node
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT || 4187);
const BASE = process.env.E2E_BASE || '/local-reader/';
const URL = `http://127.0.0.1:${PORT}${BASE}`;
const SHOTS = resolve(root, 'test-results/e2e');
mkdirSync(SHOTS, { recursive: true });

const env = { ...process.env, BASE_PATH: BASE };
const fixture = (name) => resolve(root, 'fixtures', name);

function runSync(command, args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function waitForServer(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function launchBrowser() {
  try {
    return await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
  } catch (error) {
    console.warn('Chrome channel is unavailable, trying bundled Chromium:', error.message.split('\n')[0]);
    return await chromium.launch({ headless: true });
  }
}

function trackErrors(page, errors) {
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
}

async function assertClean(errors, context) {
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 150));
  assert.deepEqual(errors, [], `${context}: unexpected browser errors`);
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(name);
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.error(`  ✗ ${name}`);
    throw error;
  }
}

async function openDoc(page, file, { badge, title }) {
  await page.setInputFiles('input[type=file]', fixture(file));
  await page.waitForFunction(
    ({ expectedBadge, expectedTitle }) => {
      const badgeText = document.querySelector('.format-badge')?.textContent?.trim();
      return (
        badgeText === expectedBadge &&
        document.title.includes(expectedTitle) &&
        !document.querySelector('.loading-overlay')
      );
    },
    { expectedBadge: badge, expectedTitle: title },
    { timeout: 20000 },
  );
}

async function waitPdfReady(page, minimum = 1) {
  await page.waitForSelector('.pdf-page', { timeout: 20000 });
  await page.waitForFunction(
    (count) => document.querySelectorAll('.pdf-text-layer[data-ready="true"]').length >= count,
    minimum,
    { timeout: 25000 },
  );
}

async function openSearch(page) {
  await page.locator('.search-fab').click();
  await page.waitForSelector('.search-bar');
  await page.waitForFunction(() => document.activeElement?.classList.contains('search-input'));
}

async function closeSearchWithEscape(page) {
  await page.locator('.search-input').press('Escape');
  await page.waitForFunction(() => !document.querySelector('.search-bar'));
}

async function highlightState(page) {
  return page.evaluate(() => ({
    all: CSS.highlights?.get('reader-search') ? [...CSS.highlights.get('reader-search')].length : 0,
    current: CSS.highlights?.get('reader-search-current')
      ? [...CSS.highlights.get('reader-search-current')].length
      : 0,
  }));
}

async function searchStatus(page) {
  return (await page.locator('.search-status').textContent())?.trim() ?? '';
}

async function parseCurrentOfTotal(page) {
  const status = await searchStatus(page);
  const match = /^(\d+) из (\d+)$/.exec(status);
  assert.ok(match, `Expected "N из M" search status, got "${status}"`);
  return { current: Number(match[1]), total: Number(match[2]) };
}

async function getScrollMetrics(page) {
  return page.evaluate(() => {
    const scroller = document.querySelector('#reader-scroll');
    const thumb = document.querySelector('.custom-scrollbar-thumb');
    const track = document.querySelector('.custom-scrollbar');
    return {
      top: scroller.scrollTop,
      max: scroller.scrollHeight - scroller.clientHeight,
      thumb: thumb.getBoundingClientRect().toJSON(),
      track: track.getBoundingClientRect().toJSON(),
      aria: Number(thumb.getAttribute('aria-valuenow')),
      visible: track.classList.contains('is-visible'),
    };
  });
}

async function openToc(page) {
  const isOpen = await page.locator('.toc-panel').evaluate((node) => node.classList.contains('is-open'));
  if (!isOpen) await page.locator('.topbar button[aria-label="Содержание"]').click();
  await page.waitForSelector('.toc-panel.is-open');
}

async function closeToc(page) {
  const isOpen = await page.locator('.toc-panel').evaluate((node) => node.classList.contains('is-open'));
  if (isOpen) await page.locator('.toc-header button[aria-label="Закрыть содержание"]').click();
  await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
}

runSync('npm', ['run', 'build']);

const server = spawn(
  'npm',
  ['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(PORT), '--bypass-lock'],
  { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] },
);
let serverLog = '';
server.stdout.on('data', (chunk) => (serverLog += chunk));
server.stderr.on('data', (chunk) => (serverLog += chunk));

let browser;
let failed = false;

try {
  await waitForServer(URL);
  browser = await launchBrowser();

  // ── Desktop ────────────────────────────────────────────────────────────
  console.log(`\nDesktop · ${URL}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  trackErrors(page, errors);

  await step('landing page and PWA manifest are valid', async () => {
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.landing');
    assert.equal(await page.locator('.landing h1').textContent(), 'Читайте без лишнего.');
    assert.deepEqual(Array.from(await page.locator('.format-list li').allTextContents()), ['PDF', 'DOCX', 'TXT', 'MD']);

    const manifest = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link) return null;
      const response = await fetch(link.href);
      return { href: link.href, data: await response.json() };
    });
    assert.ok(manifest, 'manifest link is present');
    assert.ok(manifest.href.endsWith(`${BASE}manifest.webmanifest`));
    assert.equal(manifest.data.name, 'Читалка');
    assert.equal(manifest.data.display, 'standalone');
    assert.ok(manifest.data.start_url.endsWith(BASE));
    assert.equal(manifest.data.icons.length, 3);
    const iconOk = await page.evaluate(async (icons) => {
      const results = await Promise.all(icons.map((icon) => fetch(new URL(icon.src, document.querySelector('link[rel="manifest"]').href)).then((r) => r.ok && r.headers.get('content-type')?.includes('png'))));
      return results.every(Boolean);
    }, manifest.data.icons);
    assert.ok(iconOk, 'all manifest icons resolve to PNG files');
  });

  await step('Markdown: nested TOC with unique Cyrillic anchors, code fences excluded', async () => {
    await openDoc(page, 'sample.md', { badge: 'MD', title: 'Заметки о внимательном чтении' });
    assert.equal(await page.locator('.prose h1, .prose h2, .prose h3').count(), 9);
    assert.equal(await page.locator('.prose h1').first().getAttribute('id'), 'заметки-о-внимательном-чтении');
    assert.equal(await page.locator('.prose h3').nth(0).getAttribute('id'), 'абзац-как-единица-внимания');
    assert.equal(await page.locator('.prose h3').nth(1).getAttribute('id'), 'абзац-как-единица-внимания-2');
    assert.ok((await page.locator('.prose pre code').textContent()).includes('# Эта строка внутри блока кода'));

    await openToc(page);
    assert.equal(await page.locator('.toc-link').count(), 9);
    assert.ok((await page.locator('.toc-link').allTextContents()).every((label) => !label.includes('блока кода')));
    assert.equal(await page.locator('.toc-panel .toc-list .toc-list').count() > 0, true);

    await page.locator('.toc-link', { hasText: 'Поиск по файлу' }).click();
    await page.waitForTimeout(800);
    const metrics = await page.locator('#reader-scroll').evaluate((el) => el.scrollTop);
    assert.ok(metrics > 500, `TOC navigation should scroll, got ${metrics}`);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Поиск по файлу']);

    await page.locator('#reader-scroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(300);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Заметки о внимательном чтении']);

    // Collapsing a branch hides its children.
    const before = await page.locator('.toc-link').count();
    await page.locator('.toc-toggle.is-expanded').first().click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('.toc-link').count()) < before, 'collapsed branch hides nested items');
    await page.locator('.toc-toggle:not(.is-expanded)').first().click();
    await closeToc(page);
  });

  await step('Search: expands from FAB, counts matches, Enter/Shift+Enter navigate, Esc clears', async () => {
    await page.locator('.search-fab').click();
    await page.waitForSelector('.search-bar');
    await page.waitForFunction(() => document.activeElement?.classList.contains('search-input'));
    await page.locator('.search-input').fill('внимание');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '1 из 3');
    let highlights = await highlightState(page);
    assert.equal(highlights.all, 3);
    assert.ok(highlights.current >= 1);

    await page.locator('.search-input').press('Enter');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '2 из 3');
    await page.locator('.search-input').press('Shift+Enter');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '1 из 3');

    await page.locator('.search-input').fill('слово');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '1 из 5');
    highlights = await highlightState(page);
    assert.ok(highlights.all >= 5, 'all matches are highlighted across inline markup');

    await page.locator('.search-input').fill('еще');
    await page.waitForFunction(() => /^\d+ из \d+$/.test(document.querySelector('.search-status')?.textContent?.trim() ?? ''));
    const yoCount = await parseCurrentOfTotal(page);
    assert.ok(yoCount.total >= 1, 'е/ё folding finds "ещё" when searching "еще"');

    await page.locator('.search-input').fill('нет такого слова');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === 'Не найдено');
    assert.deepEqual(await highlightState(page), { all: 0, current: 0 });

    await closeSearchWithEscape(page);
    await page.waitForFunction(() => document.activeElement?.classList.contains('search-fab'));
    assert.equal(await page.locator('.search-fab').count(), 1);
    assert.equal(await highlightState(page).then((state) => state.all + state.current), 0);
  });

  await step('Ctrl/Cmd+F shortcut opens search and focuses the field', async () => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
    await page.waitForSelector('.search-bar');
    await page.waitForFunction(() => document.activeElement?.classList.contains('search-input'));
    await page.keyboard.type('оглавление');
    await page.waitForFunction(() => /^\d+ из \d+$/.test(document.querySelector('.search-status')?.textContent?.trim() ?? ''));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
    await page.waitForTimeout(80);
    const selection = await page.evaluate(() => {
      const input = document.activeElement;
      return { start: input.selectionStart, end: input.selectionEnd, length: input.value.length };
    });
    assert.equal(selection.start, 0);
    assert.equal(selection.end, selection.length);
    await closeSearchWithEscape(page);
  });

  await step('Custom scrollbar: drag, keyboard and track click', async () => {
    await page.waitForTimeout(750);
    await page.locator('#reader-scroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(300);
    let metrics = await getScrollMetrics(page);
    assert.ok(metrics.visible, 'scrollbar is visible for long content');
    assert.ok(metrics.max > 300);
    assert.equal(metrics.aria, 0, `scrollTop=${metrics.top}, max=${metrics.max}`);

    // Drag thumb.
    const thumbBox = metrics.thumb;
    await page.mouse.move(thumbBox.x + thumbBox.width / 2, thumbBox.y + 12);
    await page.mouse.down();
    await page.mouse.move(thumbBox.x + thumbBox.width / 2, thumbBox.y + 100, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    metrics = await getScrollMetrics(page);
    assert.ok(metrics.top > 120, `drag should scroll down, got ${metrics.top}`);
    assert.ok(metrics.aria > 5);

    // Keyboard End/Home when thumb is focused.
    await page.locator('.custom-scrollbar-thumb').focus();
    await page.keyboard.press('End');
    await page.waitForTimeout(750);
    metrics = await getScrollMetrics(page);
    assert.ok(metrics.top > metrics.max - 5, 'End scrolls to the bottom');
    assert.equal(metrics.aria, 100);

    await page.keyboard.press('Home');
    await page.waitForTimeout(750);
    metrics = await getScrollMetrics(page);
    assert.ok(metrics.top < 5, 'Home scrolls back to top');

    // Track click in the middle.
    const track = metrics.track;
    await page.mouse.click(track.x + track.width / 2, track.y + track.height * 0.55);
    await page.waitForTimeout(800);
    metrics = await getScrollMetrics(page);
    assert.ok(metrics.top > metrics.max * 0.3 && metrics.top < metrics.max * 0.8, `track click jumps to ~55%, got ${metrics.top}/${metrics.max}`);
    await page.locator('#reader-scroll').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(250);
  });

  await step('Settings: themes, font size, column width and outside click', async () => {
    await page.locator('[data-settings-toggle]').click();
    await page.waitForSelector('.settings-popover');

    await page.getByRole('button', { name: 'Тёмная' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.getByRole('button', { name: 'Сепия' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'sepia');
    await page.getByRole('button', { name: 'Светлая' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');

    const fontSizeBefore = parseFloat(await page.locator('.prose').evaluate((el) => getComputedStyle(el).fontSize));
    await page.getByRole('button', { name: 'Увеличить шрифт' }).click();
    const fontSizeAfter = parseFloat(await page.locator('.prose').evaluate((el) => getComputedStyle(el).fontSize));
    assert.equal(Math.round(fontSizeAfter - fontSizeBefore), 1);

    const widthBefore = parseFloat(await page.locator('.prose').evaluate((el) => getComputedStyle(el).maxWidth));
    await page.getByRole('button', { name: 'Широкая' }).click();
    const widthAfter = parseFloat(await page.locator('.prose').evaluate((el) => getComputedStyle(el).maxWidth));
    assert.equal(widthBefore, 720);
    assert.equal(widthAfter, 820);

    await page.mouse.click(500, 420);
    await page.waitForFunction(() => !document.querySelector('.settings-popover'));
    assert.equal(await page.locator('.prose').evaluate((el) => getComputedStyle(el).maxWidth), '820px');
  });

  await step('DOCX: custom heading styles, title mapping, cached TOC removed', async () => {
    await openDoc(page, 'sample.docx', { badge: 'DOCX', title: 'Устройство внимательного чтения' });
    const text = await page.locator('.prose').textContent();
    assert.ok(text.includes('Устройство внимательного чтения'));
    assert.ok(!text.includes('устаревшее'), 'cached TOC heading must not be rendered');
    assert.ok(!text.includes('..........'), 'cached TOC entries must not be rendered');
    assert.equal(await page.locator('.prose .doc-title').textContent(), 'Устройство внимательного чтения');
    assert.match(await page.locator('.prose').innerHTML(), /<h1 id="пользовательский-заголовок"[^>]*>Пользовательский заголовок<\/h1>/);
    assert.match(await page.locator('.prose').innerHTML(), /<h2 id="особый-раздел"[^>]*>Особый раздел<\/h2>/);
    assert.equal(await page.locator('.prose .table-wrap').count(), 1);
    assert.equal(await page.locator('.prose table tr').count(), 4);

    await openToc(page);
    assert.deepEqual(Array.from(await page.locator('.toc-link').allTextContents()), [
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
    await closeToc(page);

    await openSearch(page);
    await page.locator('.search-input').fill('внимание');
    await page.waitForFunction(() => /^\d+ из \d+$/.test(document.querySelector('.search-status')?.textContent?.trim() ?? ''));
    const count = await parseCurrentOfTotal(page);
    assert.ok(count.total >= 4, `expected several matches in DOCX, got ${count.total}`);
    const highlights = await highlightState(page);
    assert.ok(highlights.all >= 1 && highlights.current >= 1);
    await closeSearchWithEscape(page);
  });

  await step('TXT: Windows-1251 decoding, part/chapter hierarchy, empty TOC state', async () => {
    await openDoc(page, 'sample-1251.txt', { badge: 'TXT', title: 'sample-1251' });
    const text = await page.locator('.prose').textContent();
    assert.ok(text.includes('Внимание — редкий ресурс'));
    await openToc(page);
    assert.deepEqual(Array.from(await page.locator('.toc-link').allTextContents()), [
      'ЧАСТЬ ПЕРВАЯ. ВНИМАНИЕ',
      'Глава 1. Начало',
      'Глава 2. Продолжение',
      'ЧАСТЬ ВТОРАЯ. ПРАКТИКА',
      'Глава 3. Упражнения',
      'Глава 4. Итоги',
    ]);
    await page.locator('.toc-link', { hasText: 'Глава 1. Начало' }).click();
    await page.waitForTimeout(700);
    assert.ok((await page.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 20);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Глава 1. Начало']);
    await closeToc(page);

    await openDoc(page, 'plain.txt', { badge: 'TXT', title: 'plain' });
    await openToc(page);
    await page.waitForSelector('.toc-empty');
    assert.ok((await page.locator('.toc-empty').textContent()).includes('Оглавления нет'));
    await closeToc(page);
  });

  await step('PDF: outline tree, nested destinations and page rendering', async () => {
    await openDoc(page, 'sample.pdf', { badge: 'PDF', title: 'Внимательное чтение' });
    await waitPdfReady(page, 1);
    assert.equal(await page.locator('.pdf-page').count(), 4);
    const pageBox = await page.locator('.pdf-page').first().boundingBox();
    assert.ok(pageBox.width > 350 && pageBox.width <= 921, `unexpected PDF page width ${pageBox.width}`);

    await openToc(page);
    assert.deepEqual(Array.from(await page.locator('.toc-link').allTextContents()), [
      'Введение',
      'Зачем нужно оглавление',
      'Как устроен поиск',
      'Практика',
      'Внимание и текст',
      'Итоги',
      'Что дальше',
      'Приложение',
    ]);
    const indent = Array.from(await page.locator('.toc-link').evaluateAll((links) => links.map((link) => parseFloat(getComputedStyle(link.parentElement).paddingLeft))));
    assert.equal(indent[0], 8);
    assert.equal(indent[1], 22);
    assert.equal(indent[4], 22);

    await page.locator('.toc-link', { hasText: 'Внимание и текст' }).click();
    await page.waitForTimeout(1300);
    assert.ok((await page.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 1800);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Внимание и текст']);
    await page.waitForSelector('.pdf-page[data-page-index="2"] .pdf-text-layer[data-ready="true"]', { timeout: 15000 });
    const pageInView = await page.evaluate(() => {
      const scroller = document.querySelector('#reader-scroll').getBoundingClientRect();
      const page = document.querySelector('.pdf-page[data-page-index="2"]').getBoundingClientRect();
      return page.top < scroller.bottom && page.bottom > scroller.top;
    });
    assert.ok(pageInView, 'outline destination page is visible');
    await page.screenshot({ path: resolve(SHOTS, 'pdf-outline.png') });
    await closeToc(page);
  });

  await step('PDF search: whole-document count, lazy page highlights, navigation', async () => {
    await openSearch(page);
    await page.locator('.search-input').fill('внимание');
    await page.waitForFunction(() => /^1 из \d+$/.test(document.querySelector('.search-status')?.textContent?.trim() ?? ''), null, { timeout: 15000 });
    const total = (await parseCurrentOfTotal(page)).total;
    assert.ok(total >= 10, `expected many matches in PDF, got ${total}`);
    await page.waitForFunction(() => CSS.highlights?.get('reader-search-current')?.size >= 1);
    let highlights = await highlightState(page);
    assert.ok(highlights.all >= 1 && highlights.current >= 1);

    for (let i = 0; i < 4; i++) {
      await page.locator('.search-input').press('Enter');
      await page.waitForFunction((expected) => document.querySelector('.search-status')?.textContent?.trim().startsWith(`${expected} из`), i + 2);
      await page.waitForFunction(() => CSS.highlights?.get('reader-search-current')?.size >= 1);
      highlights = await highlightState(page);
      assert.ok(highlights.current >= 1, 'current PDF match stays highlighted after jumping');
    }
    assert.ok((await page.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 500);
    await page.screenshot({ path: resolve(SHOTS, 'pdf-search.png') });

    await page.locator('.search-input').fill('нет такого слова');
    await page.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === 'Не найдено');
    assert.deepEqual(await highlightState(page), { all: 0, current: 0 });
    await closeSearchWithEscape(page);
    assert.equal(await highlightState(page).then((state) => state.all + state.current), 0);
  });

  await step('PDF without bookmarks falls back to a page list', async () => {
    await openDoc(page, 'no-outline.pdf', { badge: 'PDF', title: 'Документ без закладок' });
    await waitPdfReady(page, 1);
    assert.equal(await page.locator('.pdf-page').count(), 2);
    await openToc(page);
    assert.ok((await page.locator('.toc-note').textContent()).includes('нет закладок'));
    assert.deepEqual(Array.from(await page.locator('.toc-link').allTextContents()), ['Страница 1', 'Страница 2']);
    await page.locator('.toc-link', { hasText: 'Страница 2' }).click();
    await page.waitForTimeout(900);
    assert.ok((await page.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 400);
    await page.waitForSelector('.pdf-page[data-page-index="1"] .pdf-text-layer[data-ready="true"]', { timeout: 15000 });
    await closeToc(page);
  });

  await step('Broken file: readable error toast and the current document stays open', async () => {
    await page.setInputFiles('input[type=file]', fixture('broken.pdf'));
    await page.waitForSelector('.toast-error');
    assert.ok((await page.locator('.toast-error').textContent()).includes('Не удалось открыть PDF'));
    assert.equal(await page.locator('.toast-error').count(), 1);
    assert.equal(await page.locator('.pdf-page').count(), 2);
    assert.equal(await page.locator('.pdf-page').first().isVisible(), true);
  });

  await step('Drag and drop: overlay and opening a dropped TXT file', async () => {
    const bytes = Array.from(readFileSync(fixture('plain.txt')));
    await page.evaluate(
      ({ name, data }) => {
        const file = new File([new Uint8Array(data)], name, { type: 'text/plain' });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        const makeEvent = (type) => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
        window.dispatchEvent(makeEvent('dragenter'));
        window.dispatchEvent(makeEvent('dragover'));
        window.__e2eDrop = () => window.dispatchEvent(makeEvent('drop'));
      },
      { name: 'plain.txt', data: bytes },
    );
    await page.waitForSelector('.drop-overlay');
    await page.screenshot({ path: resolve(SHOTS, 'drop-overlay.png') });
    await page.evaluate(() => window.__e2eDrop());
    await page.waitForFunction(
      () => document.title.startsWith('plain —') && !!document.querySelector('.prose') && !document.querySelector('.drop-overlay'),
      null,
      { timeout: 15000 },
    );
    assert.ok((await page.locator('.prose').textContent()).includes('Простой текст без глав и заголовков'));
  });

  await step('PWA: service worker precaches everything and works offline (PDF + DOCX)', async () => {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });

    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.landing', { timeout: 15000 });
    assert.equal(await page.locator('.landing h1').textContent(), 'Читайте без лишнего.');

    await openDoc(page, 'sample.pdf', { badge: 'PDF', title: 'Внимательное чтение' });
    await waitPdfReady(page, 1);
    assert.equal(await page.locator('.pdf-page').count(), 4);
    await openToc(page);
    assert.equal(await page.locator('.toc-link').count(), 8);
    await closeToc(page);

    await openDoc(page, 'sample.docx', { badge: 'DOCX', title: 'Устройство внимательного чтения' });
    assert.equal(await page.locator('.prose h1, .prose h2, .prose h3').count(), 10);
    await context.setOffline(false);
  });

  await step('No browser errors on desktop', async () => {
    await assertClean(errors, 'desktop');
  });

  await context.close();

  // ── Mobile ─────────────────────────────────────────────────────────────
  console.log('\nMobile · 390×844');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  const mobileErrors = [];
  trackErrors(mobile, mobileErrors);

  await step('Mobile: landing has no horizontal overflow', async () => {
    await mobile.goto(URL, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.landing');
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `landing horizontal overflow: ${overflow}`);
  });

  await step('Mobile: drawer TOC, reading and search bar fit the viewport', async () => {
    await openDoc(mobile, 'sample.md', { badge: 'MD', title: 'Заметки о внимательном чтении' });
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `reader horizontal overflow: ${overflow}`);
    const headingHyphens = await mobile.locator('.prose h1').evaluate((el) => getComputedStyle(el).hyphens);
    assert.equal(headingHyphens, 'manual');

    await mobile.locator('.topbar button[aria-label="Содержание"]').click();
    await mobile.waitForSelector('.toc-panel.is-open');
    await mobile.waitForTimeout(350);
    const panel = await mobile.locator('.toc-panel').boundingBox();
    assert.ok(panel.x >= -1 && panel.width <= 340, `mobile TOC width ${panel.width}`);
    assert.equal(await mobile.locator('.toc-backdrop').count(), 1);
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-toc.png') });

    await mobile.locator('.toc-link', { hasText: 'Поиск по файлу' }).click();
    await mobile.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await mobile.waitForTimeout(700);
    assert.ok((await mobile.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 400);

    await openSearch(mobile);
    const bar = await mobile.locator('.search-bar').boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= 390, `search bar fits viewport: ${JSON.stringify(bar)}`);
    await mobile.locator('.search-input').fill('внимание');
    await mobile.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '1 из 3');
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-search.png') });
    await closeSearchWithEscape(mobile);
  });

  await step('Mobile: PDF fits width and outline navigation closes the drawer', async () => {
    await openDoc(mobile, 'sample.pdf', { badge: 'PDF', title: 'Внимательное чтение' });
    await waitPdfReady(mobile, 1);
    const geometry = await mobile.evaluate(() => {
      const scroller = document.querySelector('#reader-scroll').getBoundingClientRect();
      const page = document.querySelector('.pdf-page').getBoundingClientRect();
      return { scrollerWidth: scroller.width, pageLeft: page.left, pageRight: page.right, pageWidth: page.width };
    });
    assert.ok(geometry.pageLeft >= 0 && geometry.pageRight <= geometry.scrollerWidth + 1, 'PDF page fits mobile scroller');
    assert.ok(geometry.pageWidth > 300 && geometry.pageWidth < geometry.scrollerWidth);
    assert.ok((await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);

    await mobile.locator('.topbar button[aria-label="Содержание"]').click();
    await mobile.waitForSelector('.toc-panel.is-open');
    const firstChildIndent = await mobile.locator('.toc-link').nth(1).evaluate((el) => getComputedStyle(el.parentElement).paddingLeft);
    assert.equal(firstChildIndent, '22px');
    await mobile.locator('.toc-link', { hasText: 'Практика' }).click();
    await mobile.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await mobile.waitForTimeout(1000);
    assert.ok((await mobile.locator('#reader-scroll').evaluate((el) => el.scrollTop)) > 700);
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-pdf.png') });
  });

  await step('No browser errors on mobile', async () => {
    await assertClean(mobileErrors, 'mobile');
  });

  await mobileContext.close();
  console.log(`\n✓ E2E passed: ${results.length} checks`);
} catch (error) {
  failed = true;
  console.error('\nE2E failed:', error);
  try {
    const pages = browser?.contexts().flatMap((ctx) => ctx.pages()) ?? [];
    for (const [index, page] of pages.entries()) {
      await page.screenshot({ path: resolve(SHOTS, `failure-${index}.png`) }).catch(() => {});
    }
  } catch {
    // Ignore screenshot failures.
  }
} finally {
  await browser?.close().catch(() => {});
  server.kill('SIGTERM');
  if (serverLog.includes('error') && failed) console.error(serverLog.slice(-2000));
  process.exit(failed ? 1 : 0);
}
