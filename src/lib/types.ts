import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { TocEntry, TocSource } from './toc';

export type DocumentFormat = 'pdf' | 'docx' | 'txt' | 'md';

export interface PdfPageSize {
  /** CSS pixels at scale 1 */
  width: number;
  height: number;
}

interface DocumentBase {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  format: DocumentFormat;
  toc: TocEntry[];
  tocSource: TocSource;
}

export interface HtmlDocument extends DocumentBase {
  kind: 'html';
  format: 'docx' | 'txt' | 'md';
  html: string;
}

export interface PdfDocument extends DocumentBase {
  kind: 'pdf';
  format: 'pdf';
  pdf: PDFDocumentProxy;
  pageCount: number;
  pageSizes: PdfPageSize[];
}

export type LoadedDocument = HtmlDocument | PdfDocument;

export interface LoadProgress {
  label: string;
  loaded?: number;
  total?: number;
}

export type ProgressCallback = (progress: LoadProgress) => void;

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown'] as const;
