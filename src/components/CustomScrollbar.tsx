import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

interface CustomScrollbarProps {
  scrollerRef: RefObject<HTMLElement | null>;
  controlsId: string;
}

interface DragState {
  pointerId: number;
  startY: number;
  startScrollTop: number;
  ratio: number;
}

const MIN_THUMB_HEIGHT = 38;

/**
 * Overlay scrollbar. Native scrolling, wheel, touch and keyboard continue to work;
 * only the visual scrollbar of the scroller is hidden via CSS.
 */
export function CustomScrollbar({ scrollerRef, controlsId }: CustomScrollbarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [dragging, setDragging] = useState(false);

  const sync = useCallback(() => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !track || !thumb) return;

    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const overflow = scrollHeight > clientHeight + 1;
    setHasOverflow((previous) => (previous === overflow ? previous : overflow));

    const trackHeight = track.clientHeight;
    if (!overflow || trackHeight <= 0) {
      thumb.style.height = '0px';
      return;
    }

    const maxScroll = scrollHeight - clientHeight;
    const proportional = (clientHeight / scrollHeight) * trackHeight;
    const thumbHeight = Math.min(trackHeight, Math.max(MIN_THUMB_HEIGHT, proportional));
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
    const top = progress * maxThumbTop;

    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translate3d(0, ${top}px, 0)`;
    const percent = Math.round(progress * 100);
    thumb.setAttribute('aria-valuenow', String(percent));
    thumb.setAttribute('aria-valuetext', `${percent}%`);
  }, [scrollerRef]);

  const scheduleSync = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      sync();
    });
  }, [sync]);

  const flashActivity = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    track.classList.add('is-active');
    if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      if (!dragRef.current) track.classList.remove('is-active');
    }, 900);
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const handleScroll = () => {
      scheduleSync();
      flashActivity();
    };

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', scheduleSync);

    const resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(scroller);
    const content = scroller.firstElementChild;
    if (content) resizeObserver.observe(content);

    const mutationObserver = new MutationObserver(() => {
      scheduleSync();
      const currentContent = scroller.firstElementChild;
      if (currentContent) resizeObserver.observe(currentContent);
    });
    mutationObserver.observe(scroller, { childList: true, subtree: false });

    const fonts = document.fonts;
    const handleFonts = () => scheduleSync();
    fonts?.addEventListener?.('loadingdone', handleFonts);
    fonts?.ready.then(scheduleSync).catch(() => undefined);

    // Images load asynchronously and change content height.
    const imageLoadHandler = () => scheduleSync();
    scroller.addEventListener('load', imageLoadHandler, true);

    sync();
    const initialRaf = requestAnimationFrame(sync);

    return () => {
      cancelAnimationFrame(initialRaf);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      scroller.removeEventListener('scroll', handleScroll);
      scroller.removeEventListener('load', imageLoadHandler, true);
      window.removeEventListener('resize', scheduleSync);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      fonts?.removeEventListener?.('loadingdone', handleFonts);
    };
  }, [scrollerRef, scheduleSync, flashActivity, sync]);

  const handleThumbPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !track || !thumb) return;

    event.preventDefault();
    event.stopPropagation();
    thumb.focus({ preventScroll: true });

    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    const availableTrack = Math.max(1, track.clientHeight - thumb.offsetHeight);
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: scroller.scrollTop,
      ratio: maxScroll / availableTrack,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort (synthetic events in tests may not support it).
    }
    track.classList.add('is-active');
    setDragging(true);
  };

  const handleThumbPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const scroller = scrollerRef.current;
    if (!drag || !scroller || drag.pointerId !== event.pointerId) return;
    const delta = event.clientY - drag.startY;
    scroller.scrollTop = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, drag.startScrollTop + delta * drag.ratio));
    sync();
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore capture release errors.
    }
    setDragging(false);
    flashActivity();
  };

  const jumpToPosition = (clientY: number) => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !track || !thumb) return;
    const rect = track.getBoundingClientRect();
    const thumbHeight = thumb.offsetHeight;
    const available = Math.max(1, rect.height - thumbHeight);
    const desiredTop = Math.min(available, Math.max(0, clientY - rect.top - thumbHeight / 2));
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    const target = (desiredTop / available) * maxScroll;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ top: target, behavior: reduceMotion ? 'auto' : 'smooth' });
    flashActivity();
  };

  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('.custom-scrollbar-thumb')) return;
    event.preventDefault();
    thumbRef.current?.focus({ preventScroll: true });
    jumpToPosition(event.clientY);
  };

  const handleThumbKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const page = Math.max(80, scroller.clientHeight * 0.85);
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto';
    let delta: number | null = null;
    let absolute: number | null = null;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        delta = 56;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        delta = -56;
        break;
      case 'PageDown':
        delta = page;
        break;
      case 'PageUp':
        delta = -page;
        break;
      case ' ':
        delta = event.shiftKey ? -page : page;
        break;
      case 'Home':
        absolute = 0;
        break;
      case 'End':
        absolute = scroller.scrollHeight - scroller.clientHeight;
        break;
      default:
        return;
    }

    event.preventDefault();
    if (absolute !== null) {
      scroller.scrollTo({ top: absolute, behavior: smooth });
    } else if (delta !== null) {
      scroller.scrollBy({ top: delta, behavior: smooth });
    }
    flashActivity();
  };

  return (
    <div
      ref={trackRef}
      className={`custom-scrollbar${hasOverflow ? ' is-visible' : ''}${dragging ? ' is-dragging' : ''}`}
      aria-hidden={!hasOverflow}
      onPointerDown={handleTrackPointerDown}
    >
      <div
        ref={thumbRef}
        className="custom-scrollbar-thumb"
        role="scrollbar"
        aria-controls={controlsId}
        aria-orientation="vertical"
        aria-label="Прокрутка документа"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        tabIndex={hasOverflow ? 0 : -1}
        onPointerDown={handleThumbPointerDown}
        onPointerMove={handleThumbPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={handleThumbKeyDown}
      />
    </div>
  );
}
