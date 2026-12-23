import type { DocumentFormat, LoadedDocument } from './types';

export const RECENT_DB_NAME = 'local-reader';
export const RECENT_STORE_NAME = 'recentFiles';

export const MAX_RECENT_FILES = 12;
export const MAX_RECENT_FILE_BYTES = 150 * 1024 * 1024;
export const MAX_RECENT_TOTAL_BYTES = 300 * 1024 * 1024;

export interface RecentFileMeta {
  id: string;
  fileName: string;
  title: string;
  format: DocumentFormat;
  size: number;
  lastModified: number;
  mime: string;
  openedAt: number;
}

export interface RecentFileRecord extends RecentFileMeta {
  blob: Blob;
}

export type RecentSaveReason = 'too-large' | 'quota' | 'unavailable';

export interface RecentSaveResult {
  saved: boolean;
  reason?: RecentSaveReason;
  meta?: RecentFileMeta;
}

interface RecentLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

const DEFAULT_LIMITS: RecentLimits = {
  maxFiles: MAX_RECENT_FILES,
  maxFileBytes: MAX_RECENT_FILE_BYTES,
  maxTotalBytes: MAX_RECENT_TOTAL_BYTES,
};

export interface SaveRecentOptions {
  limits?: Partial<RecentLimits>;
  openedAt?: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let persistRequested = false;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(RECENT_DB_NAME, 1);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(RECENT_STORE_NAME)) {
          const store = db.createObjectStore(RECENT_STORE_NAME, { keyPath: 'id' });
          store.createIndex('openedAt', 'openedAt');
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error('Не удалось открыть хранилище'));
      request.onblocked = () => reject(new Error('Хранилище заблокировано'));
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error ? String((error as { name?: unknown }).name) : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message) : '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(message);
}

function toMeta(record: RecentFileRecord): RecentFileMeta {
  return {
    id: record.id,
    fileName: record.fileName,
    title: record.title,
    format: record.format,
    size: record.size,
    lastModified: record.lastModified,
    mime: record.mime,
    openedAt: record.openedAt,
  };
}

export function makeRecentId(file: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export async function listRecentFiles(): Promise<RecentFileMeta[]> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(RECENT_STORE_NAME, 'readonly');
    const records = await new Promise<RecentFileRecord[]>((resolve, reject) => {
      const request = tx.objectStore(RECENT_STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as RecentFileRecord[]);
      request.onerror = () => reject(request.error ?? new Error('Не удалось прочитать список'));
    });
    return records
      .filter((record) => record && typeof record.id === 'string' && Boolean(record.blob))
      .map(toMeta)
      .sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

export async function getRecentFile(id: string): Promise<RecentFileRecord | null> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(RECENT_STORE_NAME, 'readonly');
    const record = await new Promise<RecentFileRecord | undefined>((resolve, reject) => {
      const request = tx.objectStore(RECENT_STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result as RecentFileRecord | undefined);
      request.onerror = () => reject(request.error ?? new Error('Не удалось прочитать файл'));
    });
    return record ?? null;
  } catch {
    return null;
  }
}

export async function getRecentFileAsFile(id: string): Promise<File | null> {
  const record = await getRecentFile(id);
  if (!record || !record.blob) return null;
  return new File([record.blob], record.fileName, {
    type: record.mime || record.blob.type || '',
    lastModified: record.lastModified || Date.now(),
  });
}

function runPutTransaction(
  db: IDBDatabase,
  record: RecentFileRecord,
  limits: RecentLimits,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECENT_STORE_NAME, 'readwrite');
    const store = tx.objectStore(RECENT_STORE_NAME);
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    tx.onerror = () => fail(tx.error ?? new Error('Не удалось сохранить файл'));
    tx.onabort = () => fail(tx.error ?? new Error('Не удалось сохранить файл'));

    const getAllRequest = store.getAll();
    getAllRequest.onerror = () => {
      // The transaction will abort and reject through tx.onerror/onabort.
    };
    getAllRequest.onsuccess = () => {
      try {
        const existing = (getAllRequest.result as RecentFileRecord[]).filter(
          (item) => item && item.id !== record.id,
        );
        existing.sort((a, b) => b.openedAt - a.openedAt);
        let totalBytes = existing.reduce((sum, item) => sum + item.size, 0);

        while (
          existing.length > 0 &&
          (existing.length + 1 > limits.maxFiles || totalBytes + record.size > limits.maxTotalBytes)
        ) {
          const oldest = existing.pop();
          if (!oldest) break;
          totalBytes -= oldest.size;
          store.delete(oldest.id);
        }
        store.put(record);
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // Ignore abort errors.
        }
        fail(error);
      }
    };
  });
}

export async function saveRecentFile(
  file: File,
  doc: Pick<LoadedDocument, 'title' | 'format'>,
  options?: SaveRecentOptions,
): Promise<RecentSaveResult> {
  const limits: RecentLimits = { ...DEFAULT_LIMITS, ...options?.limits };
  if (file.size > limits.maxFileBytes || file.size > limits.maxTotalBytes) {
    return { saved: false, reason: 'too-large' };
  }

  const meta: RecentFileMeta = {
    id: makeRecentId(file),
    fileName: file.name,
    title: doc.title,
    format: doc.format,
    size: file.size,
    lastModified: file.lastModified,
    mime: file.type,
    openedAt: options?.openedAt ?? Date.now(),
  };
  const blob = file.slice(0, file.size, file.type);
  const record: RecentFileRecord = { ...meta, blob };

  let db: IDBDatabase;
  try {
    db = await openDatabase();
  } catch {
    return { saved: false, reason: 'unavailable' };
  }

  try {
    await runPutTransaction(db, record, limits);
    return { saved: true, meta };
  } catch (error) {
    if (!isQuotaError(error)) {
      return { saved: false, reason: 'unavailable' };
    }
  }

  // Quota recovery: free all other cached files and try once more.
  try {
    const existing = await listRecentFiles();
    await Promise.all(existing.filter((item) => item.id !== meta.id).map((item) => deleteRecentFile(item.id)));
    await runPutTransaction(db, record, limits);
    return { saved: true, meta };
  } catch (error) {
    return { saved: false, reason: isQuotaError(error) ? 'quota' : 'unavailable' };
  }
}

export async function deleteRecentFile(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(RECENT_STORE_NAME, 'readwrite');
    tx.objectStore(RECENT_STORE_NAME).delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Не удалось удалить файл'));
      tx.onabort = () => reject(tx.error ?? new Error('Не удалось удалить файл'));
    });
  } catch {
    // Deleting is best-effort.
  }
}

export async function clearRecentFiles(): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(RECENT_STORE_NAME, 'readwrite');
    tx.objectStore(RECENT_STORE_NAME).clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Не удалось очистить список'));
      tx.onabort = () => reject(tx.error ?? new Error('Не удалось очистить список'));
    });
  } catch {
    // Clearing is best-effort.
  }
}

/** Asks the browser to keep local data. Only meaningful when installed as a PWA. */
export function requestPersistentStorage(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // Storage API is optional.
  }
}

const timeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const dayMonthFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const fullDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

export function formatRecentOpened(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const time = timeFormatter.format(date);

  if (startOfDate === startOfToday) return `сегодня, ${time}`;
  if (startOfDate === startOfToday - dayMs) return `вчера, ${time}`;
  if (date.getFullYear() === today.getFullYear()) return dayMonthFormatter.format(date);
  return fullDateFormatter.format(date);
}
