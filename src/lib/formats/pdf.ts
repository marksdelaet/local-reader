import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { clamp, stripExtension } from '../text';
import { normalizeWhitespace, type TocEntry, type TocTarget } from '../toc';
import type { PdfDocument, PdfPageSize, ProgressCallback } from '../types';
import { cleanDocumentTitle, createDocumentId } from './helpers';

GlobalWorkerOptions.workerSrc = workerUrl;

type OutlineNode = NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>[number];

function isPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024);
  for (let i = 0; i <= limit - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

function friendlyPdfError(error: unknown): Error {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : '';
  if (name === 'PasswordException' || /password/i.test(message)) {
    return new Error('PDF защищён паролем. Снимите защиту с файла и попробуйте снова.');
  }
  if (name === 'InvalidPDFException') {
    return new Error('Не удалось открыть PDF: файл повреждён или не является PDF-документом.');
  }
  if (name === 'MissingPDFException' || /missing/i.test(message)) {
    return new Error('Не удалось прочитать PDF-файл.');
  }
  return new Error('Не удалось открыть PDF: файл повреждён или не поддерживается.');
}

async function loadPageSizes(
  pdf: PDFDocumentProxy,
  onProgress?: ProgressCallback,
): Promise<PdfPageSize[]> {
  const total = pdf.numPages;
  const sizes = new Array<PdfPageSize>(total);
  let nextIndex = 0;
  let completed = 0;

  onProgress?.({ label: 'Подготовка страниц…', loaded: 0, total });

  const worker = async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= total) return;
      const page = await pdf.getPage(index + 1);
      const viewport = page.getViewport({ scale: 1 });
      sizes[index] = { width: viewport.width, height: viewport.height };
      completed += 1;
      onProgress?.({ label: 'Подготовка страниц…', loaded: completed, total });
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, Math.max(1, total)) }, () => worker()));
  return sizes;
}

async function resolveOutlineTarget(
  pdf: PDFDocumentProxy,
  rawDestination: OutlineNode['dest'],
): Promise<TocTarget | null> {
  if (!rawDestination) return null;

  let destination: unknown = rawDestination;
  try {
    if (typeof destination === 'string') {
      destination = await pdf.getDestination(destination);
    }
  } catch {
    return null;
  }
  if (!Array.isArray(destination) || destination.length < 2) return null;

  const pageRef = destination[0] as number | { num: number; gen: number };
  let pageIndex: number;
  try {
    pageIndex = typeof pageRef === 'number' ? pageRef : await pdf.getPageIndex(pageRef);
  } catch {
    return null;
  }
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.numPages) return null;

  const modeRaw = destination[1] as string | { name?: string } | null;
  const mode = typeof modeRaw === 'string' ? modeRaw : modeRaw?.name;
  let top: number | null = null;

  if (mode === 'XYZ') {
    top = typeof destination[3] === 'number' ? destination[3] : null;
  } else if (mode === 'FitH' || mode === 'FitBH') {
    top = typeof destination[2] === 'number' ? destination[2] : null;
  } else if (mode === 'FitR') {
    top = typeof destination[5] === 'number' ? destination[5] : null;
  }

  if (top == null) {
    return { type: 'pdf', pageIndex, topRatio: null };
  }

  try {
    const page = await pdf.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1 });
    const [, viewportY] = viewport.convertToViewportPoint(0, top);
    if (!Number.isFinite(viewportY) || viewport.height <= 0) {
      return { type: 'pdf', pageIndex, topRatio: null };
    }
    return {
      type: 'pdf',
      pageIndex,
      topRatio: clamp(viewportY / viewport.height, 0, 0.98),
    };
  } catch {
    return { type: 'pdf', pageIndex, topRatio: null };
  }
}

async function buildOutlineToc(pdf: PDFDocumentProxy, outline: OutlineNode[]): Promise<TocEntry[]> {
  let counter = 0;

  const walk = async (items: OutlineNode[], level: number): Promise<TocEntry[]> => {
    const entries: TocEntry[] = [];
    for (const item of items) {
      const label = normalizeWhitespace(item.title ?? '') || 'Без названия';
      const target = await resolveOutlineTarget(pdf, item.dest);
      const children = item.items?.length ? await walk(item.items, level + 1) : [];
      entries.push({
        id: `pdf-toc-${counter++}`,
        label,
        level,
        target,
        children,
      });
    }
    return entries;
  };

  return walk(outline, 1);
}

function buildPagesToc(pageCount: number): TocEntry[] {
  return Array.from({ length: pageCount }, (_, pageIndex) => ({
    id: `pdf-page-${pageIndex + 1}`,
    label: `Страница ${pageIndex + 1}`,
    level: 1,
    target: { type: 'pdf', pageIndex, topRatio: null },
    children: [],
  }));
}

export async function parsePdf(file: File, onProgress?: ProgressCallback): Promise<PdfDocument> {
  onProgress?.({ label: 'Загружаю PDF…' });
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length === 0) throw new Error('Файл пуст.');
  if (!isPdfHeader(bytes)) {
    throw new Error('Не удалось открыть PDF: файл повреждён или не является PDF-документом.');
  }

  const base = import.meta.env.BASE_URL;
  const loadingTask = getDocument({
    data: bytes,
    cMapUrl: `${base}pdf/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}pdf/standard_fonts/`,
    wasmUrl: `${base}pdf/wasm/`,
    iccUrl: `${base}pdf/iccs/`,
  });

  loadingTask.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
    if (total > 0) {
      onProgress?.({ label: 'Загружаю PDF…', loaded, total });
    }
  };

  let pdf: PDFDocumentProxy;
  try {
    pdf = await loadingTask.promise;
  } catch (error) {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore cleanup errors after a failed load.
    }
    throw friendlyPdfError(error);
  }

  try {
    const pageSizes = await loadPageSizes(pdf, onProgress);

    onProgress?.({ label: 'Читаю оглавление…' });
    const rawOutline = await pdf.getOutline().catch(() => null);
    const outlineToc = rawOutline && rawOutline.length > 0 ? await buildOutlineToc(pdf, rawOutline) : [];
    const tocSource = outlineToc.length > 0 ? 'outline' : 'pages';
    const toc = outlineToc.length > 0 ? outlineToc : buildPagesToc(pdf.numPages);

    let metaTitle: string | null = null;
    try {
      const metadata = await pdf.getMetadata();
      const info = metadata.info as { Title?: unknown } | undefined;
      if (typeof info?.Title === 'string') metaTitle = info.Title;
    } catch {
      // Metadata is optional.
    }

    const fallbackTitle = stripExtension(file.name) || 'Без названия';

    return {
      id: createDocumentId(file),
      kind: 'pdf',
      format: 'pdf',
      title: cleanDocumentTitle(metaTitle, cleanDocumentTitle(fallbackTitle, 'Без названия')),
      fileName: file.name,
      fileSize: file.size,
      pdf,
      pageCount: pdf.numPages,
      pageSizes,
      toc,
      tocSource,
    };
  } catch (error) {
    try {
      await pdf.loadingTask.destroy();
    } catch {
      // Ignore cleanup errors.
    }
    if (error instanceof Error && error.message.includes('паролем')) throw error;
    throw friendlyPdfError(error);
  }
}
