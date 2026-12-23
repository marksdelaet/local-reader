// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearRecentFiles,
  deleteRecentFile,
  formatRecentOpened,
  getRecentFileAsFile,
  listRecentFiles,
  makeRecentId,
  saveRecentFile,
} from '../src/lib/recent-store';

function makeFile(name: string, content: string, options?: { type?: string; lastModified?: number }): File {
  return new File([content], name, {
    type: options?.type ?? 'text/plain',
    lastModified: options?.lastModified ?? 1_700_000_000_000,
  });
}

describe('recent files storage', () => {
  beforeEach(async () => {
    await clearRecentFiles();
  });

  it('stores file bytes and reopens them as a File', async () => {
    const file = makeFile('notes.txt', 'Привет, мир!', { type: 'text/plain', lastModified: 12345 });
    const result = await saveRecentFile(file, { title: 'Заметки', format: 'txt' }, { openedAt: 100 });

    expect(result.saved).toBe(true);
    expect(result.meta).toMatchObject({
      id: makeRecentId(file),
      fileName: 'notes.txt',
      title: 'Заметки',
      format: 'txt',
      size: file.size,
      lastModified: 12345,
      openedAt: 100,
    });

    const list = await listRecentFiles();
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Заметки');

    const reopened = await getRecentFileAsFile(result.meta!.id);
    expect(reopened).not.toBeNull();
    expect(reopened!.name).toBe('notes.txt');
    expect(reopened!.type).toBe('text/plain');
    expect(reopened!.lastModified).toBe(12345);
    expect(reopened!.size).toBe(file.size);
    expect(await reopened!.text()).toBe('Привет, мир!');
  });

  it('sorts by last opened time and updates an existing record instead of duplicating it', async () => {
    const first = makeFile('first.txt', 'one', { lastModified: 1 });
    const second = makeFile('second.txt', 'two', { lastModified: 2 });
    await saveRecentFile(first, { title: 'Первый', format: 'txt' }, { openedAt: 100 });
    await saveRecentFile(second, { title: 'Второй', format: 'txt' }, { openedAt: 200 });

    expect((await listRecentFiles()).map((item) => item.fileName)).toEqual(['second.txt', 'first.txt']);

    await saveRecentFile(first, { title: 'Первый (снова)', format: 'txt' }, { openedAt: 300 });
    const list = await listRecentFiles();
    expect(list).toHaveLength(2);
    expect(list.map((item) => item.fileName)).toEqual(['first.txt', 'second.txt']);
    expect(list[0].title).toBe('Первый (снова)');
    expect(list[0].openedAt).toBe(300);
  });

  it('evicts the oldest files when count or total size limits are exceeded', async () => {
    const limits = { maxFiles: 2, maxFileBytes: 100, maxTotalBytes: 20 };
    const a = makeFile('a.txt', '12345678', { lastModified: 1 });
    const b = makeFile('b.txt', '12345678', { lastModified: 2 });
    const c = makeFile('c.txt', '12345678', { lastModified: 3 });

    await saveRecentFile(a, { title: 'A', format: 'txt' }, { openedAt: 1, limits });
    await saveRecentFile(b, { title: 'B', format: 'txt' }, { openedAt: 2, limits });
    await saveRecentFile(c, { title: 'C', format: 'txt' }, { openedAt: 3, limits });

    // 24 bytes total would exceed 20, so the oldest record is removed.
    expect((await listRecentFiles()).map((item) => item.title)).toEqual(['C', 'B']);

    const d = makeFile('d.txt', '1234567', { lastModified: 4 });
    const e = makeFile('e.txt', '1234567', { lastModified: 5 });
    await saveRecentFile(d, { title: 'D', format: 'txt' }, { openedAt: 4, limits });
    await saveRecentFile(e, { title: 'E', format: 'txt' }, { openedAt: 5, limits });
    const list = await listRecentFiles();
    expect(list).toHaveLength(2);
    expect(list.map((item) => item.title)).toEqual(['E', 'D']);
  });

  it('does not store files above the per-file limit', async () => {
    const big = makeFile('big.txt', 'x'.repeat(11));
    const result = await saveRecentFile(
      big,
      { title: 'Большой', format: 'txt' },
      { limits: { maxFiles: 5, maxFileBytes: 10, maxTotalBytes: 100 } },
    );
    expect(result).toEqual({ saved: false, reason: 'too-large' });
    expect(await listRecentFiles()).toEqual([]);
  });

  it('deletes individual records and clears the whole list', async () => {
    const a = makeFile('a.txt', 'a', { lastModified: 1 });
    const b = makeFile('b.txt', 'b', { lastModified: 2 });
    const ra = await saveRecentFile(a, { title: 'A', format: 'txt' }, { openedAt: 1 });
    const rb = await saveRecentFile(b, { title: 'B', format: 'txt' }, { openedAt: 2 });

    await deleteRecentFile(ra.meta!.id);
    expect((await listRecentFiles()).map((item) => item.id)).toEqual([rb.meta!.id]);
    expect(await getRecentFileAsFile(ra.meta!.id)).toBeNull();

    await clearRecentFiles();
    expect(await listRecentFiles()).toEqual([]);
    expect(await getRecentFileAsFile(rb.meta!.id)).toBeNull();
  });
});

describe('formatRecentOpened', () => {
  const now = new Date(2026, 2, 15, 18, 0, 0).getTime();

  it('formats today and yesterday with time', () => {
    expect(formatRecentOpened(new Date(2026, 2, 15, 9, 5, 0).getTime(), now)).toMatch(/^сегодня, 09:05$/);
    expect(formatRecentOpened(new Date(2026, 2, 14, 21, 40, 0).getTime(), now)).toMatch(/^вчера, 21:40$/);
  });

  it('formats older dates within the same year and across years', () => {
    const sameYear = formatRecentOpened(new Date(2026, 0, 10, 12, 0, 0).getTime(), now);
    expect(sameYear).toMatch(/10/);
    expect(sameYear).not.toMatch(/2026/);
    const previousYear = formatRecentOpened(new Date(2025, 10, 3, 12, 0, 0).getTime(), now);
    expect(previousYear).toMatch(/2025/);
  });
});
