#!/usr/bin/env node
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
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

const A11Y_SELECTOR = [
  '[role]',
  '[aria-label]',
  '[aria-labelledby]',
  '[aria-live]',
  '[aria-current]',
  '[aria-expanded]',
  '[aria-controls]',
  '[aria-hidden]',
  '[aria-busy]',
  '[aria-pressed]',
  '[aria-valuenow]',
  '[aria-valuemin]',
  '[aria-valuemax]',
  '[aria-valuetext]',
  '[inert]',
  '[tabindex]',
].join(',');

async function assertNoA11yAttributes(page, context) {
  const found = await page.evaluate((selector) => {
    return Array.from(document.querySelectorAll(selector))
      .slice(0, 8)
      .map((element) => element.outerHTML.slice(0, 160));
  }, A11Y_SELECTOR);
  assert.equal(found.length, 0, `${context}: accessibility attributes found: ${found.join(' | ')}`);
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
      maxScroll: scroller.scrollHeight - scroller.clientHeight,
      clientHeight: scroller.clientHeight,
      scrollHeight: scroller.scrollHeight,
      thumb: thumb.getBoundingClientRect().toJSON(),
      track: track.getBoundingClientRect().toJSON(),
      thumbHeightRaw: parseFloat(thumb.style.height) || 0,
      visible: track.classList.contains('is-visible'),
      thumbRole: thumb.getAttribute('role'),
      thumbTabIndex: thumb.getAttribute('tabindex'),
      thumbStyleTransform: thumb.style.transform,
    };
  });
}

function expectedThumbHeight(metrics) {
  const trackHeight = metrics.track.height;
  return Math.min(
    trackHeight,
    Math.max(38, (metrics.clientHeight / metrics.scrollHeight) * trackHeight),
  );
}

async function openToc(page) {
  const isOpen = await page.locator('.toc-panel').evaluate((node) => node.classList.contains('is-open'));
  if (!isOpen) await page.locator('.topbar button[title="Содержание"]').click();
  await page.waitForSelector('.toc-panel.is-open');
  await page.waitForTimeout(330);
}

async function closeToc(page) {
  const isOpen = await page.locator('.toc-panel').evaluate((node) => node.classList.contains('is-open'));
  if (isOpen) await page.locator('.toc-header button').click();
  await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
  await page.waitForTimeout(120);
}

async function touchSwipe(client, page, { fromX, fromY, toX, toY, steps = 8, pause = 16, beforeEnd }) {
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: fromX, y: fromY, id: 1 }],
  });
  for (let i = 1; i <= steps; i++) {
    const x = fromX + ((toX - fromX) * i) / steps;
    const y = fromY + ((toY - fromY) * i) / steps;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y, id: 1 }],
    });
    await page.waitForTimeout(pause);
  }
  if (beforeEnd) await beforeEnd();
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(140);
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

  await step('Landing: native fixed shell, no zoom, no accessibility attributes, valid PWA manifest', async () => {
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.landing');
    assert.equal(await page.locator('.landing h1').textContent(), 'Читайте без лишнего.');
    assert.deepEqual(Array.from(await page.locator('.format-list li').allTextContents()), ['PDF', 'DOCX', 'TXT', 'MD']);
    assert.equal(await page.locator('.recents').count(), 0, 'recents are hidden when empty');
    await assertNoA11yAttributes(page, 'landing');

    const shell = await page.evaluate(() => {
      const html = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      const scroll = getComputedStyle(document.querySelector('.landing-scroll'));
      const viewport = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
      const input = document.querySelector('input[type="file"]');
      return {
        htmlPosition: html.position,
        htmlOverflow: html.overflow,
        htmlOverscroll: html.overscrollBehavior,
        bodyPosition: body.position,
        bodyOverflow: body.overflow,
        bodyOverscroll: body.overscrollBehavior,
        scrollOverscroll: scroll.overscrollBehavior,
        scrollTouchAction: scroll.touchAction,
        viewport,
        hiddenInput: input?.hasAttribute('hidden'),
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert.equal(shell.htmlPosition, 'fixed');
    assert.equal(shell.htmlOverflow, 'hidden');
    assert.equal(shell.htmlOverscroll, 'none');
    assert.equal(shell.bodyPosition, 'fixed');
    assert.equal(shell.bodyOverflow, 'hidden');
    assert.equal(shell.bodyOverscroll, 'none');
    assert.equal(shell.scrollOverscroll, 'none');
    assert.equal(shell.scrollTouchAction, 'pan-y');
    assert.match(shell.viewport, /maximum-scale=1/);
    assert.match(shell.viewport, /user-scalable=no/);
    assert.equal(shell.hiddenInput, true);
    assert.ok(shell.overflowX <= 0, `landing horizontal overflow: ${shell.overflowX}`);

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
      const results = await Promise.all(
        icons.map((icon) =>
          fetch(new URL(icon.src, document.querySelector('link[rel="manifest"]').href)).then(
            (response) => response.ok && response.headers.get('content-type')?.includes('png'),
          ),
        ),
      );
      return results.every(Boolean);
    }, manifest.data.icons);
    assert.ok(iconOk, 'all manifest icons resolve to PNG files');
  });

  await step('Markdown: TOC overlay closes on select, nested unique anchors, active section tracking', async () => {
    await openDoc(page, 'sample.md', { badge: 'MD', title: 'Заметки о внимательном чтении' });
    assert.equal(await page.locator('.prose h1, .prose h2, .prose h3').count(), 9);
    assert.equal(await page.locator('.prose h1').first().getAttribute('id'), 'заметки-о-внимательном-чтении');
    assert.equal(await page.locator('.prose h3').nth(0).getAttribute('id'), 'абзац-как-единица-внимания');
    assert.equal(await page.locator('.prose h3').nth(1).getAttribute('id'), 'абзац-как-единица-внимания-2');
    assert.ok((await page.locator('.prose pre code').textContent()).includes('# Эта строка внутри блока кода'));

    const proseBefore = await page.locator('.prose').evaluate((element) => element.getBoundingClientRect().toJSON());
    await openToc(page);
    const proseDuring = await page.locator('.prose').evaluate((element) => element.getBoundingClientRect().toJSON());
    assert.equal(proseDuring.x, proseBefore.x, 'TOC overlay must not reflow the document');
    assert.equal(proseDuring.width, proseBefore.width);
    const panelBox = await page.locator('.toc-panel').boundingBox();
    assert.ok(panelBox.width <= 340 && panelBox.x >= -1, 'drawer overlays the content');
    assert.equal(await page.locator('.toc-link').count(), 9);
    assert.ok((await page.locator('.toc-link').allTextContents()).every((label) => !label.includes('блока кода')));
    assert.equal(await page.locator('.toc-panel .toc-list .toc-list').count() > 0, true);
    await assertNoA11yAttributes(page, 'markdown + toc');

    await page.locator('.toc-link', { hasText: 'Поиск по файлу' }).click();
    await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await page.waitForTimeout(900);
    assert.ok((await page.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 500);

    await openToc(page);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Поиск по файлу']);

    await page.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.waitForTimeout(350);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Заметки о внимательном чтении']);

    const before = await page.locator('.toc-link').count();
    await page.locator('.toc-toggle.is-expanded').first().click();
    await page.waitForTimeout(120);
    assert.ok((await page.locator('.toc-link').count()) < before, 'collapsing hides nested items');
    await page.locator('.toc-toggle:not(.is-expanded)').first().click();
    await closeToc(page);
    await page.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.waitForTimeout(150);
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
    await assertNoA11yAttributes(page, 'markdown + search');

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
    assert.equal(await page.locator('.search-fab').count(), 1);
    assert.equal(await highlightState(page).then((state) => state.all + state.current), 0);
  });

  await step('Ctrl/Cmd+F opens search and selects the existing query', async () => {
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

  await step('Custom scrollbar: live geometry, drag, track click and resize recalculation, no ARIA', async () => {
    await page.waitForTimeout(750);
    await page.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.waitForTimeout(300);
    let metrics = await getScrollMetrics(page);
    assert.ok(metrics.visible, 'scrollbar is visible for long content');
    assert.ok(metrics.max > 300);
    assert.ok(Math.abs(metrics.thumb.height - expectedThumbHeight(metrics)) < 1.5, 'thumb height matches live geometry');
    assert.equal(metrics.thumbRole, null);
    assert.equal(metrics.thumbTabIndex, null);

    const thumbBox = metrics.thumb;
    await page.mouse.move(thumbBox.x + thumbBox.width / 2, thumbBox.y + 12);
    await page.mouse.down();
    await page.mouse.move(thumbBox.x + thumbBox.width / 2, thumbBox.y + 100, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    metrics = await getScrollMetrics(page);
    assert.ok(metrics.top > 120, `drag should scroll down, got ${metrics.top}`);
    assert.ok(metrics.thumb.y > thumbBox.y + 20, 'thumb follows the pointer');

    const track = metrics.track;
    await page.mouse.click(track.x + track.width / 2, track.y + track.height * 0.55);
    await page.waitForTimeout(800);
    metrics = await getScrollMetrics(page);
    assert.ok(
      metrics.top > metrics.max * 0.3 && metrics.top < metrics.max * 0.8,
      `track click jumps to ~55%, got ${metrics.top}/${metrics.max}`,
    );

    // Resize must recompute thumb height from live scrollHeight/clientHeight.
    await page.setViewportSize({ width: 1040, height: 640 });
    await page.waitForTimeout(500);
    const resized = await getScrollMetrics(page);
    assert.ok(resized.visible);
    assert.ok(
      Math.abs(resized.thumb.height - expectedThumbHeight(resized)) < 2,
      `thumb height after resize: ${resized.thumb.height} vs expected ${expectedThumbHeight(resized)}`,
    );
    const thumbBeforeDrag = resized.thumb;
    await page.mouse.move(thumbBeforeDrag.x + thumbBeforeDrag.width / 2, thumbBeforeDrag.y + 20);
    await page.mouse.down();
    await page.mouse.move(thumbBeforeDrag.x + thumbBeforeDrag.width / 2, thumbBeforeDrag.y - 120, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const afterDrag = await getScrollMetrics(page);
    assert.ok(afterDrag.top < resized.top, 'dragging up scrolls back');
    assert.ok(Math.abs(afterDrag.thumb.height - expectedThumbHeight(afterDrag)) < 2, 'thumb stays consistent after drag');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(450);
    await page.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.waitForTimeout(200);
  });

  await step('Settings: themes, 16px search input, font size, column width and outside click', async () => {
    await page.locator('[data-settings-toggle]').click();
    await page.waitForSelector('.settings-popover');
    await assertNoA11yAttributes(page, 'settings popover');

    await page.locator('.theme-option', { hasText: 'Тёмная' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.locator('.theme-option', { hasText: 'Сепия' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'sepia');
    await page.locator('.theme-option', { hasText: 'Светлая' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');

    const fontSizeBefore = parseFloat(await page.locator('.prose').evaluate((element) => getComputedStyle(element).fontSize));
    await page.locator('.settings-step[title="Увеличить шрифт"]').click();
    const fontSizeAfter = parseFloat(await page.locator('.prose').evaluate((element) => getComputedStyle(element).fontSize));
    assert.equal(Math.round(fontSizeAfter - fontSizeBefore), 1);

    const widthBefore = parseFloat(await page.locator('.prose').evaluate((element) => getComputedStyle(element).maxWidth));
    await page.locator('.measure-option', { hasText: 'Широкая' }).click();
    const widthAfter = parseFloat(await page.locator('.prose').evaluate((element) => getComputedStyle(element).maxWidth));
    assert.equal(widthBefore, 720);
    assert.equal(widthAfter, 820);

    await page.mouse.click(500, 420);
    await page.waitForFunction(() => !document.querySelector('.settings-popover'));
    assert.equal(await page.locator('.prose').evaluate((element) => getComputedStyle(element).maxWidth), '820px');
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
    await assertNoA11yAttributes(page, 'docx');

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
    await assertNoA11yAttributes(page, 'docx + search');
    await page.locator('.search-input').fill('внимание');
    await page.waitForFunction(() => /^\d+ из \d+$/.test(document.querySelector('.search-status')?.textContent?.trim() ?? ''));
    const count = await parseCurrentOfTotal(page);
    assert.ok(count.total >= 4, `expected several matches in DOCX, got ${count.total}`);
    const highlights = await highlightState(page);
    assert.ok(highlights.all >= 1 && highlights.current >= 1);
    const inputFontSize = await page.locator('.search-input').evaluate((element) => getComputedStyle(element).fontSize);
    assert.equal(inputFontSize, '16px', 'search input font-size must be at least 16px');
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
    await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await page.waitForTimeout(700);
    assert.ok((await page.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 20);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Глава 1. Начало']);

    await openDoc(page, 'plain.txt', { badge: 'TXT', title: 'plain' });
    await openToc(page);
    await page.waitForSelector('.toc-empty');
    assert.ok((await page.locator('.toc-empty').textContent()).includes('Оглавления нет'));
    await closeToc(page);
  });

  await step('PDF: outline tree in overlay drawer, exact destination, page rendering', async () => {
    await openDoc(page, 'sample.pdf', { badge: 'PDF', title: 'Внимательное чтение' });
    await waitPdfReady(page, 1);
    assert.equal(await page.locator('.pdf-page').count(), 4);
    const pageBox = await page.locator('.pdf-page').first().boundingBox();
    assert.ok(pageBox.width > 350 && pageBox.width <= 921, `unexpected PDF page width ${pageBox.width}`);
    await assertNoA11yAttributes(page, 'pdf reader');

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
    const indent = Array.from(
      await page
        .locator('.toc-link')
        .evaluateAll((links) => links.map((link) => parseFloat(getComputedStyle(link.parentElement).paddingLeft))),
    );
    assert.equal(indent[0], 8);
    assert.equal(indent[1], 22);
    assert.equal(indent[4], 22);

    await page.locator('.toc-link', { hasText: 'Внимание и текст' }).click();
    await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await page.waitForTimeout(1300);
    assert.ok((await page.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 1800);
    assert.deepEqual(Array.from(await page.locator('.toc-row.is-active .toc-link').allTextContents()), ['Внимание и текст']);
    await page.waitForSelector('.pdf-page[data-page-index="2"] .pdf-text-layer[data-ready="true"]', { timeout: 15000 });
    const pageInView = await page.evaluate(() => {
      const scroller = document.querySelector('#reader-scroll').getBoundingClientRect();
      const target = document.querySelector('.pdf-page[data-page-index="2"]').getBoundingClientRect();
      return target.top < scroller.bottom && target.bottom > scroller.top;
    });
    assert.ok(pageInView, 'outline destination page is visible');
    await assertNoA11yAttributes(page, 'pdf + toc');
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
      await page.waitForFunction(
        (expected) => document.querySelector('.search-status')?.textContent?.trim().startsWith(`${expected} из`),
        i + 2,
      );
      await page.waitForFunction(() => CSS.highlights?.get('reader-search-current')?.size >= 1);
      highlights = await highlightState(page);
      assert.ok(highlights.current >= 1, 'current PDF match stays highlighted after jumping');
    }
    assert.ok((await page.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 500);
    await assertNoA11yAttributes(page, 'pdf + search');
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
    await page.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await page.waitForTimeout(900);
    assert.ok((await page.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 400);
    await page.waitForSelector('.pdf-page[data-page-index="1"] .pdf-text-layer[data-ready="true"]', { timeout: 15000 });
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
    const filePath = fixture('plain.txt');
    const bytes = Array.from(readFileSync(filePath));
    const lastModified = statSync(filePath).mtimeMs;
    await page.evaluate(
      ({ name, data, modified }) => {
        const file = new File([new Uint8Array(data)], name, { type: 'text/plain', lastModified: modified });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        const makeEvent = (type) => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer });
        window.dispatchEvent(makeEvent('dragenter'));
        window.dispatchEvent(makeEvent('dragover'));
        window.__e2eDrop = () => window.dispatchEvent(makeEvent('drop'));
      },
      { name: 'plain.txt', data: bytes, modified: lastModified },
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

  await step('Recents: files are stored in IndexedDB, survive reload, reopen and dedupe', async () => {
    await page.locator('.topbar button[title="К недавним файлам"]').click();
    await page.waitForSelector('.landing');
    await page.waitForSelector('.recents');
    await page.waitForFunction(() => document.querySelectorAll('.recent-item').length === 6);
    const titles = Array.from(await page.locator('.recent-title').allTextContents());
    assert.deepEqual(titles, [
      'plain',
      'Документ без закладок',
      'Внимательное чтение',
      'sample-1251',
      'Устройство внимательного чтения',
      'Заметки о внимательном чтении',
    ]);
    assert.ok((await page.locator('.recent-meta').first().textContent()).includes('plain.txt'));
    assert.ok((await page.locator('.recent-meta').first().textContent()).includes('сегодня'));
    await page.screenshot({ path: resolve(SHOTS, 'recents.png') });

    // Reload: the recent list is restored from IndexedDB.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.recents');
    assert.deepEqual(Array.from(await page.locator('.recent-title').allTextContents()), titles);

    // Open a stored PDF from recents.
    await page.locator('.recent-item', { hasText: 'Внимательное чтение' }).locator('.recent-open').click();
    await page.waitForFunction(
      () => document.title.startsWith('Внимательное чтение —') && document.querySelectorAll('.pdf-page').length === 4 && !document.querySelector('.loading-overlay'),
      null,
      { timeout: 20000 },
    );
    await waitPdfReady(page, 1);

    // Back to recents: the reopened file moves to the top, no duplicate appears.
    await page.locator('.topbar button[title="К недавним файлам"]').click();
    await page.waitForSelector('.recents');
    await page.waitForFunction(() => document.querySelectorAll('.recent-item').length === 6 && document.querySelector('.recent-title')?.textContent === 'Внимательное чтение');
    assert.deepEqual(Array.from(await page.locator('.recent-title').allTextContents()), [
      'Внимательное чтение',
      'plain',
      'Документ без закладок',
      'sample-1251',
      'Устройство внимательного чтения',
      'Заметки о внимательном чтении',
    ]);

    // Remove one file and verify the deletion survives reload.
    await page.locator('.recent-item', { hasText: 'plain.txt' }).locator('.recent-remove').click();
    await page.waitForFunction(() => document.querySelectorAll('.recent-item').length === 5);
    assert.ok(!(await page.locator('.recents').textContent()).includes('plain.txt'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.recents');
    assert.equal(await page.locator('.recent-item').count(), 5);
    assert.ok(!(await page.locator('.recents').textContent()).includes('plain.txt'));
    await assertNoA11yAttributes(page, 'landing with recents');
  });

  await step('PWA: service worker precaches everything and works offline, including a stored recent PDF', async () => {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });

    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.landing', { timeout: 15000 });
    assert.equal(await page.locator('.landing h1').textContent(), 'Читайте без лишнего.');
    assert.equal(await page.locator('.recent-item').count(), 5, 'recent files are available offline');

    // Reopen the stored PDF from recents while offline.
    await page.locator('.recent-item', { hasText: 'Внимательное чтение' }).locator('.recent-open').click();
    await page.waitForFunction(
      () => document.title.startsWith('Внимательное чтение —') && document.querySelectorAll('.pdf-page').length === 4 && !document.querySelector('.loading-overlay'),
      null,
      { timeout: 20000 },
    );
    await waitPdfReady(page, 1);
    await openToc(page);
    assert.equal(await page.locator('.toc-link').count(), 8);
    await closeToc(page);

    await page.locator('.topbar button[title="К недавним файлам"]').click();
    await page.waitForSelector('.landing');
    await openDoc(page, 'sample.docx', { badge: 'DOCX', title: 'Устройство внимательного чтения' });
    assert.equal(await page.locator('.prose h1, .prose h2, .prose h3').count(), 10);
    await context.setOffline(false);
  });

  await step('Recents: clear all removes the section and stays empty after reload', async () => {
    await page.locator('.topbar button[title="К недавним файлам"]').click();
    await page.waitForSelector('.recents');
    await page.locator('.recents-clear').click();
    await page.waitForFunction(() => !document.querySelector('.recents'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.landing');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.recents').count(), 0);
    assert.equal(await page.locator('.recent-item').count(), 0);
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
  const cdp = await mobileContext.newCDPSession(mobile);

  await step('Mobile: landing fits viewport, no a11y attributes, fixed app shell', async () => {
    await mobile.goto(URL, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.landing');
    await assertNoA11yAttributes(mobile, 'mobile landing');
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `landing horizontal overflow: ${overflow}`);
    const shell = await mobile.evaluate(() => ({
      bodyPosition: getComputedStyle(document.body).position,
      overscroll: getComputedStyle(document.querySelector('.landing-scroll')).overscrollBehavior,
    }));
    assert.equal(shell.bodyPosition, 'fixed');
    assert.equal(shell.overscroll, 'none');
  });

  await step('Mobile: no rubber-banding at edges, horizontal page pan is blocked, vertical scroll works', async () => {
    await openDoc(mobile, 'sample.md', { badge: 'MD', title: 'Заметки о внимательном чтении' });
    await mobile.waitForTimeout(500);
    assert.equal(await mobile.locator('.prose h1').evaluate((element) => getComputedStyle(element).hyphens), 'manual');
    await mobile.evaluate(() => {
      window.__touchMoves = [];
      window.addEventListener(
        'touchmove',
        (event) => {
          window.__touchMoves.push(event.defaultPrevented);
        },
        { passive: true },
      );
    });

    // Pulling down at the very top must be cancelled by the overscroll guard.
    await mobile.evaluate(() => {
      window.__touchMoves = [];
    });
    await touchSwipe(cdp, mobile, { fromX: 190, fromY: 300, toX: 190, toY: 520, steps: 8 });
    const topPull = await mobile.evaluate(() => ({
      top: document.querySelector('#reader-scroll').scrollTop,
      moves: [...window.__touchMoves],
      tocOpen: document.querySelector('.toc-panel').classList.contains('is-open'),
    }));
    assert.equal(topPull.top, 0);
    assert.ok(topPull.moves.length >= 4 && topPull.moves.every(Boolean), 'top overscroll touch moves are cancelled');
    assert.equal(topPull.tocOpen, false);

    // Horizontal swipe over regular text must not pan the page or open the drawer.
    await mobile.evaluate(() => {
      window.__touchMoves = [];
    });
    await touchSwipe(cdp, mobile, { fromX: 280, fromY: 330, toX: 110, toY: 336, steps: 7 });
    const sideways = await mobile.evaluate(() => ({
      left: document.querySelector('#reader-scroll').scrollLeft,
      pageX: window.scrollX,
      moves: [...window.__touchMoves],
      tocOpen: document.querySelector('.toc-panel').classList.contains('is-open'),
      scrollWidth: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.equal(sideways.left, 0);
    assert.equal(sideways.pageX, 0);
    assert.equal(sideways.tocOpen, false);
    assert.ok(sideways.scrollWidth <= 0);
    assert.ok(sideways.moves.length >= 4 && sideways.moves.every(Boolean), 'horizontal page pan is cancelled');

    // Vertical swipe inside content still scrolls natively.
    await mobile.evaluate(() => {
      window.__touchMoves = [];
    });
    await touchSwipe(cdp, mobile, { fromX: 195, fromY: 690, toX: 195, toY: 280, steps: 12 });
    await mobile.waitForTimeout(250);
    const scrolled = await mobile.evaluate(() => ({
      top: document.querySelector('#reader-scroll').scrollTop,
      moves: [...window.__touchMoves],
    }));
    assert.ok(scrolled.top > 200, `vertical scroll should work, got ${scrolled.top}`);
    assert.ok(scrolled.moves.some((value) => value === false), 'regular vertical scrolling is not prevented');

    // Pulling further up at the bottom boundary is cancelled.
    await mobile.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await mobile.waitForTimeout(200);
    await mobile.evaluate(() => {
      window.__touchMoves = [];
    });
    await touchSwipe(cdp, mobile, { fromX: 195, fromY: 560, toX: 195, toY: 320, steps: 8 });
    const bottomPull = await mobile.evaluate(() => {
      const scroller = document.querySelector('#reader-scroll');
      return {
        atBottom: Math.abs(scroller.scrollTop - (scroller.scrollHeight - scroller.clientHeight)) < 2,
        moves: [...window.__touchMoves],
      };
    });
    assert.ok(bottomPull.atBottom);
    assert.ok(bottomPull.moves.length >= 4 && bottomPull.moves.every(Boolean), 'bottom overscroll touch moves are cancelled');
  });

  await step('Mobile: edge swipe opens the TOC drawer, vertical scroll keeps it open, swipe left closes it', async () => {
    await mobile.locator('#reader-scroll').evaluate((element) => {
      element.scrollTop = 0;
    });
    await mobile.waitForTimeout(200);

    // Interactive drag from the left edge.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 8, y: 430, id: 1 }] });
    let midState = null;
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8 + (222 * i) / 8, y: 432, id: 1 }] });
      await mobile.waitForTimeout(16);
      if (i === 4) {
        midState = await mobile.evaluate(() => {
          const body = document.querySelector('.reader-body');
          const panel = document.querySelector('.toc-panel');
          const backdrop = document.querySelector('.toc-backdrop');
          return {
            dragging: body.classList.contains('is-toc-dragging'),
            left: panel.getBoundingClientRect().left,
            width: panel.getBoundingClientRect().width,
            backdropOpacity: Number(getComputedStyle(backdrop).opacity),
            scrollTop: document.querySelector('#reader-scroll').scrollTop,
          };
        });
      }
    }
    assert.ok(midState, 'mid-drag state captured');
    assert.equal(midState.dragging, true);
    assert.ok(midState.left < 0 && midState.left > -midState.width, 'drawer follows the finger');
    assert.ok(midState.backdropOpacity > 0.2 && midState.backdropOpacity < 0.9, 'backdrop fades with progress');
    assert.equal(midState.scrollTop, 0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mobile.waitForTimeout(400);
    assert.equal(await mobile.locator('.toc-panel').evaluate((element) => element.classList.contains('is-open')), true);
    const panelBox = await mobile.locator('.toc-panel').boundingBox();
    assert.ok(panelBox.x >= -1 && panelBox.width <= 340, `mobile TOC box: ${JSON.stringify(panelBox)}`);
    await assertNoA11yAttributes(mobile, 'mobile drawer');
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-drawer.png') });

    // Vertical swipe inside the drawer keeps it open.
    await touchSwipe(cdp, mobile, { fromX: 300, fromY: 700, toX: 302, toY: 560, steps: 7 });
    await mobile.waitForTimeout(150);
    assert.equal(await mobile.locator('.toc-panel').evaluate((element) => element.classList.contains('is-open')), true);

    // Horizontal swipe left closes it.
    await touchSwipe(cdp, mobile, { fromX: 300, fromY: 460, toX: 70, toY: 464, steps: 9 });
    await mobile.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await mobile.waitForTimeout(350);
    assert.equal(await mobile.locator('.toc-panel').evaluate((element) => getComputedStyle(element).visibility), 'hidden');

    // Open by button and pick an item: drawer closes and the document scrolls.
    await mobile.locator('.topbar button[title="Содержание"]').click();
    await mobile.waitForSelector('.toc-panel.is-open');
    await mobile.waitForTimeout(330);
    await mobile.locator('.toc-link', { hasText: 'Поиск по файлу' }).click();
    await mobile.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await mobile.waitForTimeout(900);
    assert.ok((await mobile.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 400);
  });

  await step('Mobile: search bar fits, input is 16px (no iOS focus zoom), visual viewport stays at scale 1', async () => {
    await openSearch(mobile);
    const bar = await mobile.locator('.search-bar').boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= 390, `search bar fits viewport: ${JSON.stringify(bar)}`);
    const font = await mobile.locator('.search-input').evaluate((element) => getComputedStyle(element).fontSize);
    assert.equal(font, '16px', 'input font-size must be 16px to prevent iOS auto-zoom');
    await mobile.locator('.search-input').fill('внимание');
    await mobile.waitForFunction(() => document.querySelector('.search-status')?.textContent?.trim() === '1 из 3');
    const zoom = await mobile.evaluate(() => ({
      scale: window.visualViewport?.scale ?? 1,
      width: window.visualViewport?.width ?? window.innerWidth,
      innerWidth: window.innerWidth,
      active: document.activeElement?.className,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
    }));
    assert.equal(zoom.active, 'search-input');
    assert.equal(zoom.scale, 1);
    assert.ok(Math.abs(zoom.width - zoom.innerWidth) < 1, 'viewport was not zoomed by focusing the input');
    assert.match(zoom.viewportMeta, /maximum-scale=1/);
    assert.match(zoom.viewportMeta, /user-scalable=no/);
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-search.png') });
    await closeSearchWithEscape(mobile);
  });

  await step('Mobile: recents list fits in one column and reopens a stored file', async () => {
    await mobile.locator('.topbar button[title="К недавним файлам"]').click();
    await mobile.waitForSelector('.landing');
    await mobile.waitForSelector('.recents');
    const layout = await mobile.evaluate(() => {
      const items = [...document.querySelectorAll('.recent-item')];
      const boxes = items.map((item) => item.getBoundingClientRect().toJSON());
      return {
        count: items.length,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        allSameLeft: boxes.every((box) => Math.abs(box.left - boxes[0].left) < 1),
        fits: boxes.every((box) => box.left >= 0 && box.right <= window.innerWidth),
      };
    });
    assert.ok(layout.count >= 1);
    assert.ok(layout.overflowX <= 0);
    assert.ok(layout.allSameLeft, 'recents use a single column on mobile');
    assert.ok(layout.fits, 'recent cards fit the viewport');
    await mobile.screenshot({ path: resolve(SHOTS, 'mobile-recents.png') });
    await mobile.locator('.recent-item', { hasText: 'Заметки о внимательном чтении' }).locator('.recent-open').click();
    await mobile.waitForFunction(
      () => document.title.startsWith('Заметки о внимательном чтении —') && !!document.querySelector('.prose') && !document.querySelector('.loading-overlay'),
      null,
      { timeout: 20000 },
    );
  });

  await step('Mobile: PDF fits width, outline drawer navigates and closes on selection', async () => {
    await openDoc(mobile, 'sample.pdf', { badge: 'PDF', title: 'Внимательное чтение' });
    await waitPdfReady(mobile, 1);
    const geometry = await mobile.evaluate(() => {
      const scroller = document.querySelector('#reader-scroll').getBoundingClientRect();
      const pdfPage = document.querySelector('.pdf-page').getBoundingClientRect();
      return {
        scrollerWidth: scroller.width,
        pageLeft: pdfPage.left,
        pageRight: pdfPage.right,
        pageWidth: pdfPage.width,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    assert.ok(geometry.pageLeft >= 0 && geometry.pageRight <= geometry.scrollerWidth + 1, 'PDF page fits mobile scroller');
    assert.ok(geometry.pageWidth > 300 && geometry.pageWidth < geometry.scrollerWidth);
    assert.ok(geometry.overflowX <= 0);
    await assertNoA11yAttributes(mobile, 'mobile pdf');

    await mobile.locator('.topbar button[title="Содержание"]').click();
    await mobile.waitForSelector('.toc-panel.is-open');
    await mobile.waitForTimeout(350);
    const firstChildIndent = await mobile.locator('.toc-link').nth(1).evaluate((element) => getComputedStyle(element.parentElement).paddingLeft);
    assert.equal(firstChildIndent, '22px');
    await mobile.locator('.toc-link', { hasText: 'Практика' }).click();
    await mobile.waitForFunction(() => !document.querySelector('.toc-panel.is-open'));
    await mobile.waitForTimeout(1000);
    assert.ok((await mobile.locator('#reader-scroll').evaluate((element) => element.scrollTop)) > 700);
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
