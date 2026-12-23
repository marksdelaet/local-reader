import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

interface CustomScrollbarProps {
  scrollerRef: RefObject<HTMLElement | null>;
}

interface DragState {
  pointerId: number;
  startY: number;
  startScrollTop: number;
  maxScroll: number;
  availableTrack: number;
}

const MIN_THUMB_HEIGHT = 38;

export function CustomScrollbar({ scrollerRef }: CustomScrollbarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Computes all geometry from live DOM values on every call: no cached sizes.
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
      thumb.style.transform = 'translate3d(0, 0, 0)';
      return;
    }

    const maxScroll = scrollHeight - clientHeight;
    const thumbHeight = Math.min(
      trackHeight,
      Math.max(MIN_THUMB_HEIGHT, (clientHeight / scrollHeight) * trackHeight),
    );
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;

    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translate3d(0, ${progress * maxThumbTop}px, 0)`;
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
    }, 1000);
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const handleScroll = () => {
      scheduleSync();
      flashActivity();
    };

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    scroller.addEventListener('load', scheduleSync, true);
    window.addEventListener('resize', scheduleSync);
    window.visualViewport?.addEventListener('resize', scheduleSync);

    const resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(scroller);
    if (scroller.firstElementChild) resizeObserver.observe(scroller.firstElementChild);

    const mutationObserver = new MutationObserver(() => {
      scheduleSync();
      if (scroller.firstElementChild) resizeObserver.observe(scroller.firstElementChild);
    });
    mutationObserver.observe(scroller, { childList: true, subtree: true });

    const handleFontsDone = () => scheduleSync();
    document.fonts?.addEventListener?.('loadingdone', handleFontsDone);
    document.fonts?.ready.then(scheduleSync).catch(() => undefined);

    sync();

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      scroller.removeEventListener('scroll', handleScroll);
      scroller.removeEventListener('load', scheduleSync, true);
      window.removeEventListener('resize', scheduleSync);
      window.visualViewport?.removeEventListener('resize', scheduleSync);
      document.fonts?.removeEventListener?.('loadingdone', handleFontsDone);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [scrollerRef, scheduleSync, flashActivity, sync]);

  const handleThumbPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !track || !thumb) return;

    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (maxScroll <= 0) return;

    event.preventDefault();
    event.stopPropagation();

    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: scroller.scrollTop,
      maxScroll,
      availableTrack: Math.max(1, track.clientHeight - thumb.offsetHeight),
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    track.classList.add('is-active');
    setDragging(true);
  };

  const handleThumbPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const scroller = scrollerRef.current;
    if (!drag || !scroller || drag.pointerId !== event.pointerId) return;
    const delta = event.clientY - drag.startY;
    const nextTop = Math.min(
      drag.maxScroll,
      Math.max(0, drag.startScrollTop + (delta * drag.maxScroll) / drag.availableTrack),
    );
    scroller.scrollTop = nextTop;
    sync();
  };

  const finishDrag = (pointerId?: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (pointerId !== undefined && drag.pointerId !== pointerId) return;
    dragRef.current = null;
    setDragging(false);
    flashActivity();
  };

  const handleThumbPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors.
    }
    finishDrag(event.pointerId);
  };

  const jumpToPosition = (clientY: number) => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    if (!scroller || !track) return;
    const trackHeight = track.clientHeight;
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (trackHeight <= 0 || maxScroll <= 0) return;

    const rect = track.getBoundingClientRect();
    const thumbHeight = Math.min(
      trackHeight,
      Math.max(MIN_THUMB_HEIGHT, (scroller.clientHeight / scroller.scrollHeight) * trackHeight),
    );
    const available = Math.max(1, trackHeight - thumbHeight);
    const desiredTop = Math.min(available, Math.max(0, clientY - rect.top - thumbHeight / 2));
    const target = (desiredTop / available) * maxScroll;

    scroller.scrollTo({ top: target, behavior: 'smooth' });
    flashActivity();
  };

  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    if ((event.target as Element).closest('.custom-scrollbar-thumb')) return;
    event.preventDefault();
    jumpToPosition(event.clientY);
  };

  return (
    <div
      ref={trackRef}
      className={`custom-scrollbar${hasOverflow ? ' is-visible' : ''}${dragging ? ' is-dragging' : ''}`}
      onPointerDown={handleTrackPointerDown}
    >
      <div
        ref={thumbRef}
        className="custom-scrollbar-thumb"
        onPointerDown={handleThumbPointerDown}
        onPointerMove={handleThumbPointerMove}
        onPointerUp={handleThumbPointerUp}
        onPointerCancel={handleThumbPointerUp}
        onLostPointerCapture={(event) => finishDrag(event.pointerId)}
      />
    </div>
  );
}
