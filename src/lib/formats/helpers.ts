import { normalizeWhitespace } from '../toc';

let documentCounter = 0;

export function createDocumentId(file: File): string {
  documentCounter += 1;
  return `${file.name}:${file.size}:${file.lastModified}:${documentCounter}`;
}

export function cleanDocumentTitle(value: string | null | undefined, fallback: string): string {
  const clean = normalizeWhitespace(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 240);
  return clean || fallback;
}

export function progressMessage(label: string, loaded?: number, total?: number) {
  return { label, loaded, total };
}
