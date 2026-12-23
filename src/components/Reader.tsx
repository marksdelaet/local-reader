import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { FolderOpen, LibraryBig, ListTree, Type } from './icons';
import {
  buildHtmlSearchIndex,
  buildPdfPageSearchIndex,
  findMatches,
  htmlMatchRanges,
  normalizeQuery,
  pdfMatchRanges,
  type HtmlSearchIndex,
  type PdfPageSearchIndex,
  type PdfSearchIndex,
  type SearchIndex,
  type SearchMatch,
} from '../lib/search/engine';
import { applySearchHighlights, clearSearchHighlights } from '../lib/search/highlight';
import { installOverscrollGuard } from '../lib/touch';
import {
  flattenToc,
  type TocEntry,
  type TocSource,
  type TocTarget,
} from '../lib/toc';
import type { LoadedDocument } from '../lib/types';
import type { ReaderSettings } from '../hooks/useSettings';
import { CustomScrollbar } from './CustomScrollbar';

const PdfViewer = lazy(() => import('./PdfViewer'));
import { SearchBar, type SearchStatus } from './SearchBar';
import { SettingsPopover } from './SettingsPopover';
import { TocPanel } from './TocPanel';

interface ReaderProps {
  doc: LoadedDocument;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onOpenFilePicker: () => void;
  onGoHome: () => void;
}

interface PdfIndexState {
  status: 'indexing' | 'ready';
  processed: number;
  total: number;
  index: PdfSearchIndex | null;
}

interface SelectionState {
  key: string;
  index: number;
}

const FORMAT_LABEL: Record<LoadedDocument['format'], string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
  md: 'MD',
};

const TOC_SCROLL_LOCK_MS = 850;

function getTargetTopInScroller(
  target: TocTarget,
  scroller: HTMLElement,
  scrollerTop: number,
): number | null {
  if (target.type === 'anchor') {
    const element = document.getElementById(target.anchorId);
    if (!element || !scroller.contains(element)) return null;
    const rect = element.getBoundingClientRect();
    return rect.top - scrollerTop + scroller.scrollTop;
  }
  const page = scroller.querySelector<HTMLElement>(`.pdf-page[data-page-index="${target.pageIndex}"]`);
  if (!page) return null;
  const rect = page.getBoundingClientRect();
  return rect.top - scrollerTop + scroller.scrollTop + (target.topRatio ?? 0) * rect.height;
}

function getHighlightWindow(total: number, current: number): number[] {
  if (total <= 2400) return Array.from({ length: total }, (_, index) => index);
  const from = Math.max(0, current - 400);
  const to = Math.min(total, current + 700);
  const indices: number[] = [];
  for (let index = from; index < to; index++) indices.push(index);
  return indices;
}

function getReadyPdfSpans(scroller: HTMLElement, pageIndex: number): HTMLElement[] | null {
  const page = scroller.querySelector<HTMLElement>(`.pdf-page[data-page-index="${pageIndex}"]`);
  const layer = page?.querySelector<HTMLElement>('.pdf-text-layer[data-ready="true"]');
  if (!layer) return null;
  return Array.from(layer.querySelectorAll<HTMLElement>('span:not(.markedContent)'));
}

export function Reader({ doc, settings, onUpdateSettings, onOpenFilePicker, onGoHome }: ReaderProps) {
  const scrollerRef = useRef<HTMLElement>(null);
  const readerBodyRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tocPinRef = useRef<{ id: string; expectedTop: number; until: number } | null>(null);
  const tocPinTimerRef = useRef<number | null>(null);
  const refreshSpyRef = useRef<(() => void) | null>(null);

  const [tocOpen, setTocOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<SelectionState>({ key: '', index: 0 });
  const [navTick, setNavTick] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pdfTextVersion, setPdfTextVersion] = useState(0);

  const [htmlIndex, setHtmlIndex] = useState<HtmlSearchIndex | null>(null);
  const [pdfIndexState, setPdfIndexState] = useState<PdfIndexState | null>(
    doc.kind === 'pdf'
      ? { status: 'indexing', processed: 0, total: doc.pageCount, index: null }
      : null,
  );

  // Window title follows the open document.
  useEffect(() => {
    document.title = `${doc.title} — Читалка`;
    return () => {
      document.title = 'Читалка';
    };
  }, [doc.title]);

  // Kill rubber-banding inside the main scroll container.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    return installOverscrollGuard(scroller);
  }, []);

  // Full-text index for HTML documents (TXT, Markdown, DOCX).
  useEffect(() => {
    if (doc.kind !== 'html' || !proseRef.current) {
      setHtmlIndex(null);
      return;
    }
    setHtmlIndex(buildHtmlSearchIndex(proseRef.current));
  }, [doc]);

  // Background page-by-page text index for PDFs.
  useEffect(() => {
    if (doc.kind !== 'pdf') return;
    let cancelled = false;
    const total = doc.pageCount;
    const pages = new Array<PdfPageSearchIndex | undefined>(total);
    let nextIndex = 0;
    let processed = 0;
    let hasText = false;

    const runWorker = async () => {
      for (;;) {
        const pageIndex = nextIndex;
        nextIndex += 1;
        if (pageIndex >= total) return;
        let data: PdfPageSearchIndex;
        try {
          data = await buildPdfPageSearchIndex(doc.pdf, pageIndex);
        } catch {
          data = {
            pageIndex,
            text: '',
            spanForChar: new Int32Array(0),
            offsetForChar: new Int32Array(0),
            spanTopRatio: [],
          };
        }
        if (cancelled) return;
        pages[pageIndex] = data;
        if (data.text.length > 0) hasText = true;
        processed += 1;
        if (processed === total) {
          setPdfIndexState({
            status: 'ready',
            processed,
            total,
            index: { kind: 'pdf', pages: pages as PdfPageSearchIndex[], hasText },
          });
        } else {
          setPdfIndexState((previous) => (previous ? { ...previous, processed } : previous));
        }
      }
    };

    const concurrency = Math.min(3, Math.max(1, total));
    for (let i = 0; i < concurrency; i++) void runWorker();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  const handlePdfTextReady = useCallback(() => {
    setPdfTextVersion((version) => version + 1);
  }, []);

  const searchIndex: SearchIndex | null = doc.kind === 'html' ? htmlIndex : pdfIndexState?.index ?? null;
  const searchStatus: SearchStatus =
    doc.kind === 'html'
      ? htmlIndex
        ? 'ready'
        : 'indexing'
      : pdfIndexState?.status === 'ready'
        ? pdfIndexState.index?.hasText
          ? 'ready'
          : 'no-text'
        : 'indexing';
  const indexProgress =
    doc.kind === 'pdf' && pdfIndexState
      ? { processed: pdfIndexState.processed, total: pdfIndexState.total }
      : undefined;

  const normalizedQuery = useMemo(() => normalizeQuery(query), [query]);
  const matches = useMemo<SearchMatch[]>(() => {
    if (searchStatus !== 'ready' || !searchIndex || !normalizedQuery) return [];
    return findMatches(searchIndex, normalizedQuery);
  }, [searchStatus, searchIndex, normalizedQuery]);

  const currentIndex =
    matches.length === 0
      ? -1
      : selection.key === normalizedQuery
        ? Math.min(selection.index, matches.length - 1)
        : 0;

  const handleQueryChange = useCallback((nextQuery: string) => {
    setQuery(nextQuery);
    setSelection({ key: normalizeQuery(nextQuery), index: 0 });
  }, []);

  const goToIndex = useCallback(
    (index: number) => {
      setSelection({ key: normalizedQuery, index });
      setNavTick((tick) => tick + 1);
    },
    [normalizedQuery],
  );

  const goNext = useCallback(() => {
    if (matches.length === 0 || currentIndex < 0) return;
    goToIndex((currentIndex + 1) % matches.length);
  }, [matches.length, currentIndex, goToIndex]);

  const goPrev = useCallback(() => {
    if (matches.length === 0 || currentIndex < 0) return;
    goToIndex((currentIndex - 1 + matches.length) % matches.length);
  }, [matches.length, currentIndex, goToIndex]);

  const handleSearchOpen = useCallback(() => setSearchOpen(true), []);
  const handleSearchClose = useCallback(() => {
    setSearchOpen(false);
    setQuery('');
    setSelection({ key: '', index: 0 });
  }, []);

  // Ctrl/Cmd+F opens the in-document search instead of the browser's find bar.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (searchOpen) {
          searchInputRef.current?.focus({ preventScroll: true });
          searchInputRef.current?.select();
        } else {
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchOpen]);

  // Clear highlights and selection when search closes and when the document unmounts.
  useEffect(() => {
    if (searchOpen && normalizedQuery) return;
    if (!searchOpen && !normalizedQuery) {
      clearSearchHighlights();
    }
  }, [searchOpen, normalizedQuery]);

  useEffect(() => () => clearSearchHighlights(), []);

  // Apply search highlights (all matches + the current one).
  useEffect(() => {
    if (
      !searchOpen ||
      !normalizedQuery ||
      searchStatus !== 'ready' ||
      !searchIndex ||
      currentIndex < 0
    ) {
      clearSearchHighlights();
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const allRanges: Range[] = [];
    const currentRanges: Range[] = [];
    const indices = getHighlightWindow(matches.length, currentIndex);
    const spansByPage = new Map<number, HTMLElement[] | null>();

    for (const matchIndex of indices) {
      const match = matches[matchIndex];
      if (!match) continue;
      const isCurrent = matchIndex === currentIndex;

      if (match.kind === 'html' && searchIndex.kind === 'html') {
        const block = searchIndex.blocks[match.blockIndex];
        if (!block) continue;
        const ranges = htmlMatchRanges(block, match.start, match.end, document);
        allRanges.push(...ranges);
        if (isCurrent) currentRanges.push(...ranges);
      } else if (match.kind === 'pdf' && searchIndex.kind === 'pdf') {
        const page = searchIndex.pages[match.pageIndex];
        if (!page) continue;
        if (!spansByPage.has(match.pageIndex)) {
          spansByPage.set(match.pageIndex, getReadyPdfSpans(scroller, match.pageIndex));
        }
        const spans = spansByPage.get(match.pageIndex);
        if (!spans || spans.length === 0) continue;
        const ranges = pdfMatchRanges(page, match.start, match.end, spans, document);
        allRanges.push(...ranges);
        if (isCurrent) currentRanges.push(...ranges);
      }
    }

    applySearchHighlights(allRanges, currentRanges);
    // pdfTextVersion makes the effect re-run when a lazily rendered page gets its text layer.
  }, [searchOpen, normalizedQuery, searchStatus, searchIndex, matches, currentIndex, pdfTextVersion]);

  // Scroll to the active match when query / match / navigation changes.
  useEffect(() => {
    if (!searchOpen || searchStatus !== 'ready' || !searchIndex || currentIndex < 0) return;
    const match = matches[currentIndex];
    const scroller = scrollerRef.current;
    if (!match || !scroller) return;

    const scrollerRect = scroller.getBoundingClientRect();
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    let targetTop: number | null = null;

    if (match.kind === 'html' && searchIndex.kind === 'html') {
      const block = searchIndex.blocks[match.blockIndex];
      if (!block) return;
      const ranges = htmlMatchRanges(block, match.start, match.end, document);
      if (ranges.length === 0) return;
      const rangeRect = ranges[0].getBoundingClientRect();
      if (rangeRect.width === 0 && rangeRect.height === 0) {
        const blockElement = ranges[0].startContainer.parentElement?.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre, div');
        if (!blockElement) return;
        const elementRect = blockElement.getBoundingClientRect();
        targetTop =
          scroller.scrollTop + (elementRect.top - scrollerRect.top) - scroller.clientHeight * 0.3;
      } else {
        targetTop =
          scroller.scrollTop + (rangeRect.top - scrollerRect.top) - scroller.clientHeight * 0.34;
      }
    } else if (match.kind === 'pdf') {
      const page = scroller.querySelector<HTMLElement>(`.pdf-page[data-page-index="${match.pageIndex}"]`);
      if (!page) return;
      const pageRect = page.getBoundingClientRect();
      targetTop =
        scroller.scrollTop +
        (pageRect.top - scrollerRect.top) +
        match.topRatio * pageRect.height -
        scroller.clientHeight * 0.32;
    }

    if (targetTop == null) return;
    scroller.scrollTo({
      top: Math.min(maxScroll, Math.max(0, targetTop)),
      behavior: 'smooth',
    });
  }, [searchOpen, searchStatus, searchIndex, matches, currentIndex, navTick]);

  // Clicking an internal link inside the document scrolls within the reader.
  const handleProseClick = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    if (!href.startsWith('#')) return;
    event.preventDefault();
    let anchorId = href.slice(1);
    try {
      anchorId = decodeURIComponent(anchorId);
    } catch {
      // Keep the raw fragment if it is not valid percent-encoding.
    }
    if (anchorId) scrollToTarget({ type: 'anchor', anchorId }, true);
  };

  const scrollToTarget = useCallback((target: TocTarget, smooth: boolean): number | null => {
    const scroller = scrollerRef.current;
    if (!scroller) return null;
    const scrollerTop = scroller.getBoundingClientRect().top;
    const targetTop = getTargetTopInScroller(target, scroller, scrollerTop);
    if (targetTop == null) return null;
    const top = Math.min(
      Math.max(0, scroller.scrollHeight - scroller.clientHeight),
      Math.max(0, targetTop - 24),
    );
    scroller.scrollTo({
      top,
      behavior: smooth ? 'smooth' : 'auto',
    });
    return top;
  }, []);

  // Scroll spy: highlight the current table-of-contents entry.
  useEffect(() => {
    if (!tocOpen) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const entries = flattenToc(doc.toc).filter((entry) => entry.target !== null);
    if (entries.length === 0) return;

    let rafId: number | null = null;
    const update = () => {
      rafId = null;
      // Keep the item clicked in the table of contents highlighted while the smooth
      // scroll settles and while the reader stays at that destination.
      const pin = tocPinRef.current;
      if (pin) {
        const withinLock = performance.now() < pin.until;
        const atDestination = Math.abs(scroller.scrollTop - pin.expectedTop) <= 4;
        if (withinLock || atDestination) {
          setActiveId((previous) => (previous === pin.id ? previous : pin.id));
          return;
        }
        tocPinRef.current = null;
      }

      const scrollerTop = scroller.getBoundingClientRect().top;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      const atBottom = maxScroll > 0 && scroller.scrollTop >= maxScroll - 2;
      let bestId: string | null = null;

      if (atBottom) {
        bestId = entries[entries.length - 1].id;
      } else {
        const threshold = Math.min(120, Math.max(64, scroller.clientHeight * 0.16));
        const scrollPosition = scroller.scrollTop + threshold;
        let bestPosition = -Infinity;

        for (const entry of entries) {
          if (!entry.target) continue;
          const position = getTargetTopInScroller(entry.target, scroller, scrollerTop);
          if (position === null) continue;
          if (position <= scrollPosition && position >= bestPosition) {
            bestPosition = position;
            bestId = entry.id;
          }
        }
      }
      setActiveId((previous) => (previous === bestId ? previous : bestId));
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(update);
    };

    scroller.addEventListener('scroll', schedule, { passive: true });
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(scroller);
    if (stageRef.current) resizeObserver.observe(stageRef.current);
    refreshSpyRef.current = schedule;
    schedule();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      scroller.removeEventListener('scroll', schedule);
      resizeObserver.disconnect();
      if (refreshSpyRef.current === schedule) refreshSpyRef.current = null;
    };
  }, [tocOpen, doc]);

  useEffect(
    () => () => {
      if (tocPinTimerRef.current !== null) window.clearTimeout(tocPinTimerRef.current);
    },
    [],
  );

  const handleTocSelect = useCallback(
    (entry: TocEntry) => {
      if (!entry.target) return;
      setActiveId(entry.id);
      const expectedTop = scrollToTarget(entry.target, true);
      if (expectedTop !== null) {
        tocPinRef.current = {
          id: entry.id,
          expectedTop,
          until: performance.now() + TOC_SCROLL_LOCK_MS,
        };
        if (tocPinTimerRef.current !== null) window.clearTimeout(tocPinTimerRef.current);
        tocPinTimerRef.current = window.setTimeout(() => {
          tocPinTimerRef.current = null;
          refreshSpyRef.current?.();
        }, TOC_SCROLL_LOCK_MS + 50);
      }
      setTocOpen(false);
    },
    [scrollToTarget],
  );

  const closeToc = useCallback(() => setTocOpen(false), []);
  const openToc = useCallback(() => setTocOpen(true), []);
  const toggleToc = useCallback(() => setTocOpen((open) => !open), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const tocSource: TocSource = doc.tocSource;

  return (
    <div className="reader" data-format={doc.format} data-search-open={searchOpen ? 'true' : 'false'}>
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="icon-button"
            onClick={onGoHome}
            title="К недавним файлам"
          >
            <LibraryBig size={19} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className={`icon-button${tocOpen ? ' is-active' : ''}`}
            onClick={toggleToc}
            title="Содержание"
          >
            <ListTree size={19} strokeWidth={1.8} />
          </button>
          <div className="doc-heading">
            <span className="doc-title" title={doc.title}>
              {doc.title}
            </span>
            <span className="format-badge">{FORMAT_LABEL[doc.format]}</span>
          </div>
        </div>
        <div className="topbar-right">
          <button
            type="button"
            className={`icon-button${settingsOpen ? ' is-active' : ''}`}
            onClick={() => setSettingsOpen((open) => !open)}
            title="Настройки чтения"
            data-settings-toggle="true"
          >
            <Type size={18} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onOpenFilePicker}
            title="Открыть другой файл"
          >
            <FolderOpen size={19} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      <div className="reader-body" ref={readerBodyRef}>
        <TocPanel
          entries={doc.toc}
          activeId={activeId}
          source={tocSource}
          open={tocOpen}
          containerRef={readerBodyRef}
          onOpen={openToc}
          onClose={closeToc}
          onSelect={handleTocSelect}
        />

        <main id="reader-scroll" ref={scrollerRef} className="reader-scroll">
          <div className="reader-stage" ref={stageRef}>
            {doc.kind === 'html' ? (
              <article
                ref={proseRef}
                className="prose"
                onClick={handleProseClick}
                dangerouslySetInnerHTML={{ __html: doc.html }}
              />
            ) : (
              <Suspense
                fallback={
                  <div className="pdf-fallback">
                    <span className="spinner" />
                  </div>
                }
              >
                <PdfViewer doc={doc} onTextLayerReady={handlePdfTextReady} />
              </Suspense>
            )}
          </div>
        </main>

        <CustomScrollbar scrollerRef={scrollerRef} />

        <SearchBar
          open={searchOpen}
          onOpen={handleSearchOpen}
          onClose={handleSearchClose}
          query={query}
          onQueryChange={handleQueryChange}
          status={searchStatus}
          indexProgress={indexProgress}
          totalMatches={matches.length}
          currentIndex={currentIndex}
          onNext={goNext}
          onPrev={goPrev}
          inputRef={searchInputRef}
        />

        <SettingsPopover
          open={settingsOpen}
          onClose={closeSettings}
          settings={settings}
          onChange={onUpdateSettings}
          isPdf={doc.kind === 'pdf'}
        />
      </div>
    </div>
  );
}
