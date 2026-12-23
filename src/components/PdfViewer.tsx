import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import type { PdfDocument, PdfPageSize } from '../lib/types';

interface PdfViewerProps {
  doc: PdfDocument;
  onTextLayerReady: (pageIndex: number) => void;
}

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  pageIndex: number;
  pageSize: PdfPageSize;
  containerWidth: number;
  visible: boolean;
  onTextLayerReady: (pageIndex: number) => void;
}

function PdfPageComponent({
  pdf,
  pageIndex,
  pageSize,
  containerWidth,
  visible,
  onTextLayerReady,
}: PdfPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);

  const scale = containerWidth > 0 ? containerWidth / pageSize.width : 0;
  const pageHeight = pageSize.height * scale;

  useEffect(() => {
    const canvas = canvasRef.current;
    const textLayerContainer = textLayerRef.current;
    if (!canvas || !textLayerContainer || !visible || scale <= 0) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayer: TextLayer | null = null;

    setLoading(true);
    textLayerContainer.replaceChildren();
    delete textLayerContainer.dataset.ready;

    const draw = async () => {
      try {
        const page = await pdf.getPage(pageIndex + 1);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));

        renderTask = page.render({
          canvas,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) return;

        // TextLayer positions spans using these CSS variables.
        textLayerContainer.style.setProperty('--total-scale-factor', String(scale));
        textLayerContainer.style.setProperty('--scale-round-x', '1px');
        textLayerContainer.style.setProperty('--scale-round-y', '1px');
        textLayerContainer.style.width = `${viewport.width}px`;
        textLayerContainer.style.height = `${viewport.height}px`;

        textLayer = new TextLayer({
          textContentSource: page.streamTextContent({
            includeMarkedContent: true,
            disableNormalization: true,
          }),
          container: textLayerContainer,
          viewport,
        });
        await textLayer.render();
        if (cancelled) return;

        // PDF.js marks text spans as presentation; strip those attributes so the app UI stays clean.
        for (const element of Array.from(textLayerContainer.querySelectorAll('*'))) {
          for (const attribute of Array.from(element.attributes)) {
            if (attribute.name === 'role' || attribute.name.startsWith('aria-')) {
              element.removeAttribute(attribute.name);
            }
          }
        }
        textLayerContainer.dataset.ready = 'true';
        setLoading(false);
        onTextLayerReady(pageIndex);
      } catch (error) {
        if (cancelled) return;
        const name = error instanceof Error ? error.name : '';
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
        setLoading(false);
        console.error(`Не удалось отрисовать страницу ${pageIndex + 1}`, error);
      }
    };

    void draw();

    return () => {
      cancelled = true;
      try {
        textLayer?.cancel();
      } catch {
        // Ignore cancellation errors.
      }
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation errors.
      }
      textLayerContainer.replaceChildren();
      delete textLayerContainer.dataset.ready;
      // Release the canvas bitmap of pages that scrolled far away.
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [pdf, pageIndex, scale, visible, onTextLayerReady]);

  return (
    <div
      className={`pdf-page${visible ? ' is-active' : ''}${loading ? ' is-loading' : ''}`}
      data-page-index={pageIndex}
      style={{ width: `${containerWidth}px`, height: `${pageHeight}px` }}
    >
      <canvas ref={canvasRef} className="pdf-canvas" />
      <div ref={textLayerRef} className="pdf-text-layer textLayer" />
      {loading ? (
        <div className="pdf-page-loader">
          <span />
        </div>
      ) : null}
    </div>
  );
}

const PdfPage = memo(PdfPageComponent);

function PdfViewerComponent({ doc, onTextLayerReady }: PdfViewerProps) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set());
  const visibleRef = useRef<Set<number>>(new Set());

  useLayoutEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const applyWidth = (nextWidth: number) => {
      const rounded = Math.max(0, Math.floor(nextWidth));
      setWidth((previous) => (Math.abs(previous - rounded) > 0.5 ? rounded : previous));
    };

    applyWidth(viewer.getBoundingClientRect().width);

    let timer: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = entry.contentRect.width;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        applyWidth(nextWidth);
      }, 100);
    });
    observer.observe(viewer);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  const ready = width > 0;

  useEffect(() => {
    if (!ready) return;
    const viewer = viewerRef.current;
    if (!viewer) return;

    const scroller = viewer.closest('.reader-scroll');
    const pageElements = Array.from(viewer.querySelectorAll<HTMLElement>('.pdf-page'));
    visibleRef.current = new Set();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.pageIndex);
          if (!Number.isInteger(index)) continue;
          if (entry.isIntersecting) {
            visibleRef.current.add(index);
          } else {
            visibleRef.current.delete(index);
          }
        }
        setVisiblePages(new Set(visibleRef.current));
      },
      {
        root: scroller,
        rootMargin: '85% 0px 85% 0px',
        threshold: 0,
      },
    );

    for (const element of pageElements) observer.observe(element);
    return () => observer.disconnect();
  }, [ready, doc.id, doc.pageCount]);

  const handleTextLayerReady = useCallback(
    (pageIndex: number) => {
      onTextLayerReady(pageIndex);
    },
    [onTextLayerReady],
  );

  return (
    <div className="pdf-viewer" ref={viewerRef}>
      {ready
        ? doc.pageSizes.map((pageSize, pageIndex) => (
            <PdfPage
              key={pageIndex}
              pdf={doc.pdf}
              pageIndex={pageIndex}
              pageSize={pageSize}
              containerWidth={width}
              visible={visiblePages.has(pageIndex)}
              onTextLayerReady={handleTextLayerReady}
            />
          ))
        : null}
    </div>
  );
}

export const PdfViewer = memo(PdfViewerComponent);
export default PdfViewer;
