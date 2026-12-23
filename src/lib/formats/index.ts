import type { DocumentFormat, LoadedDocument, ProgressCallback } from '../types';

const MIME_FORMATS: Record<string, DocumentFormat> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/x-markdown': 'md',
};

export function detectFormat(file: File): DocumentFormat | null {
  const extension = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() ?? '' : '';
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'docx';
  if (extension === 'txt') return 'txt';
  if (extension === 'md' || extension === 'markdown') return 'md';
  return MIME_FORMATS[file.type] ?? null;
}

export async function loadDocument(file: File, onProgress?: ProgressCallback): Promise<LoadedDocument> {
  const format = detectFormat(file);
  if (!format) {
    const extension = file.name.includes('.') ? file.name.split('.').pop() : '';
    throw new Error(
      extension
        ? `Формат «.${extension.toLowerCase()}» не поддерживается. Откройте PDF, DOCX, TXT или Markdown.`
        : 'Не удалось определить формат файла. Откройте PDF, DOCX, TXT или Markdown.',
    );
  }
  if (file.size === 0) {
    throw new Error('Файл пуст.');
  }

  switch (format) {
    case 'pdf': {
      const { parsePdf } = await import('./pdf');
      return parsePdf(file, onProgress);
    }
    case 'docx': {
      const { parseDocx } = await import('./docx');
      return parseDocx(file, onProgress);
    }
    case 'md': {
      const { parseMarkdown } = await import('./markdown');
      return parseMarkdown(file, onProgress);
    }
    case 'txt': {
      const { parseTxt } = await import('./txt');
      return parseTxt(file, onProgress);
    }
  }
}
