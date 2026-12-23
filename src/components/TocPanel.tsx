import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronRight, ListTree, X } from './icons';
import { installOverscrollGuard } from '../lib/touch';
import { findTocPath, type TocEntry, type TocSource } from '../lib/toc';

interface TocPanelProps {
  entries: TocEntry[];
  activeId: string | null;
  source: TocSource;
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onOpen: () => void;
  onClose: () => void;
  onSelect: (entry: TocEntry) => void;
}

interface GestureState {
  mode: 'open' | 'close';
  touchId: number;
  startX: number;
  startY: number;
  progress: number;
  active: boolean;
  samples: Array<{ x: number; time: number }>;
}

const EDGE_ZONE = 28;
const DECISION_DISTANCE = 7;
const OPEN_VELOCITY = 0.35;

function findTouch(list: TouchList, id: number): Touch | null {
  for (let index = 0; index < list.length; index++) {
    if (list[index].identifier === id) return list[index];
  }
  return null;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function TocPanel({
  entries,
  activeId,
  source,
  open,
  containerRef,
  onOpen,
  onClose,
  onSelect,
}: TocPanelProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const panelRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const onOpenRef = useRef(onOpen);
  const onCloseRef = useRef(onClose);
  openRef.current = open;
  onOpenRef.current = onOpen;
  onCloseRef.current = onClose;

  const activePath = useMemo(() => {
    const path = findTocPath(entries, activeId);
    return new Set(path.slice(0, -1).map((entry) => entry.id));
  }, [entries, activeId]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    return installOverscrollGuard(scroller);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  // Edge-swipe drawer gestures. Logic is imperative so dragging never re-renders React.
  useEffect(() => {
    const container = containerRef.current;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!container || !panel || !backdrop) return;
    const body = container;
    const drawer = panel;
    const shade = backdrop;

    let gesture: GestureState | null = null;
    let clearFrame: number | null = null;

    const applyProgress = (progress: number) => {
      const p = clamp01(progress);
      drawer.style.transform = `translate3d(${(p - 1) * 100}%, 0, 0)`;
      drawer.style.visibility = 'visible';
      drawer.style.pointerEvents = 'auto';
      shade.style.opacity = String(p);
      shade.style.visibility = 'visible';
      shade.style.pointerEvents = 'auto';
    };

    const clearInlineStyles = () => {
      drawer.style.removeProperty('transform');
      drawer.style.removeProperty('visibility');
      drawer.style.removeProperty('pointer-events');
      shade.style.removeProperty('opacity');
      shade.style.removeProperty('visibility');
      shade.style.removeProperty('pointer-events');
    };

    const removeBlockingListeners = () => {
      window.removeEventListener('touchmove', handleBlockingMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchCancel);
    };

    function handleBlockingMove(event: TouchEvent) {
      const current = gesture;
      if (!current || !current.active) return;
      const touch = findTouch(event.touches, current.touchId);
      if (!touch) return;
      event.preventDefault();
      updateActiveDrag(current, touch);
    }

    function handleTouchEnd(event: TouchEvent) {
      const current = gesture;
      if (!current) return;
      const remaining = findTouch(event.touches, current.touchId);
      if (remaining) return;
      finishGesture(current, true);
    }

    function handleTouchCancel() {
      const current = gesture;
      if (current) finishGesture(current, false);
    }

    function updateActiveDrag(current: GestureState, touch: Touch) {
      const width = Math.max(1, drawer.offsetWidth);
      const dx = touch.clientX - current.startX;
      current.progress = clamp01(current.mode === 'open' ? dx / width : 1 + dx / width);
      const now = performance.now();
      current.samples.push({ x: touch.clientX, time: now });
      if (current.samples.length > 8) current.samples.shift();
      applyProgress(current.progress);
    }

    function activateDrag(current: GestureState) {
      if (clearFrame !== null) {
        cancelAnimationFrame(clearFrame);
        clearFrame = null;
      }
      clearInlineStyles();
      removeBlockingListeners();
      current.active = true;
      body.classList.add('is-toc-dragging');
      applyProgress(current.progress);
      window.addEventListener('touchmove', handleBlockingMove, { passive: false });
      window.addEventListener('touchend', handleTouchEnd, { passive: true });
      window.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    }

    function finishGesture(current: GestureState, ended: boolean) {
      if (gesture !== current) return;
      removeBlockingListeners();
      gesture = null;

      if (!current.active) {
        body.classList.remove('is-toc-dragging');
        return;
      }

      let shouldOpen: boolean;
      if (ended) {
        const now = performance.now();
        const recent = current.samples.filter((sample) => now - sample.time < 140);
        const first = recent[0];
        const last = recent[recent.length - 1];
        const velocity =
          first && last && last.time > first.time && recent.length >= 2
            ? (last.x - first.x) / (last.time - first.time)
            : 0;
        if (velocity > OPEN_VELOCITY) shouldOpen = true;
        else if (velocity < -OPEN_VELOCITY) shouldOpen = false;
        else shouldOpen = current.progress >= 0.5;
      } else {
        shouldOpen = openRef.current ? current.progress >= 0.65 : current.progress >= 0.35;
      }

      if (shouldOpen) onOpenRef.current();
      else onCloseRef.current();

      // Re-enable CSS transitions at the current drag position. On the next frame React
      // has applied (or removed) .is-open, so clearing inline styles lets the class target
      // animate the drawer from where the finger left it.
      body.classList.remove('is-toc-dragging');
      void drawer.offsetWidth;
      if (clearFrame !== null) cancelAnimationFrame(clearFrame);
      clearFrame = requestAnimationFrame(() => {
        clearFrame = null;
        if (!gesture?.active) clearInlineStyles();
      });
    }

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        if (gesture?.active) finishGesture(gesture, false);
        gesture = null;
        return;
      }
      const touch = event.touches[0];
      const rect = body.getBoundingClientRect();
      const isOpen = openRef.current;
      if (!isOpen && touch.clientX - rect.left > EDGE_ZONE) {
        gesture = null;
        return;
      }
      gesture = {
        mode: isOpen ? 'close' : 'open',
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        progress: isOpen ? 1 : 0,
        active: false,
        samples: [{ x: touch.clientX, time: performance.now() }],
      };
    };

    const handlePassiveMove = (event: TouchEvent) => {
      const current = gesture;
      if (!current || current.active) return;
      const touch = findTouch(event.touches, current.touchId);
      if (!touch) return;
      const dx = touch.clientX - current.startX;
      const dy = touch.clientY - current.startY;

      if (Math.abs(dx) < DECISION_DISTANCE && Math.abs(dy) < DECISION_DISTANCE) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        // Vertical scroll wins: the drawer stays where it is.
        gesture = null;
        return;
      }
      const directionOk = (current.mode === 'open' && dx > 0) || (current.mode === 'close' && dx < 0);
      if (!directionOk) {
        gesture = null;
        return;
      }
      activateDrag(current);
      updateActiveDrag(current, touch);
    };

    const handleInactiveEnd = () => {
      if (gesture && !gesture.active) gesture = null;
    };

    body.addEventListener('touchstart', handleTouchStart, { passive: true });
    body.addEventListener('touchmove', handlePassiveMove, { passive: true });
    body.addEventListener('touchend', handleInactiveEnd, { passive: true });
    body.addEventListener('touchcancel', handleInactiveEnd, { passive: true });

    return () => {
      body.removeEventListener('touchstart', handleTouchStart);
      body.removeEventListener('touchmove', handlePassiveMove);
      body.removeEventListener('touchend', handleInactiveEnd);
      body.removeEventListener('touchcancel', handleInactiveEnd);
      removeBlockingListeners();
      body.classList.remove('is-toc-dragging');
      if (clearFrame !== null) cancelAnimationFrame(clearFrame);
      clearInlineStyles();
    };
  }, [containerRef]);

  const toggle = (id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderItems = (items: TocEntry[], depth: number) => (
    <ul className="toc-list">
      {items.map((entry) => {
        const hasChildren = entry.children.length > 0;
        const isCollapsed = collapsed.has(entry.id) && !activePath.has(entry.id);
        const isActive = activeId === entry.id;
        const disabled = entry.target === null;
        const visualDepth = Math.min(depth, 6);

        return (
          <li key={entry.id} className="toc-item">
            <div
              className={`toc-row${isActive ? ' is-active' : ''}`}
              style={{ paddingLeft: `${8 + visualDepth * 14}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className={`toc-toggle${isCollapsed ? '' : ' is-expanded'}`}
                  onClick={() => toggle(entry.id)}
                  title={isCollapsed ? 'Развернуть' : 'Свернуть'}
                >
                  <ChevronRight size={14} strokeWidth={2} />
                </button>
              ) : (
                <span className="toc-toggle-spacer" />
              )}
              <button
                type="button"
                className="toc-link"
                onClick={() => onSelect(entry)}
                disabled={disabled}
                title={disabled ? 'У этого пункта нет назначения в документе' : entry.label}
              >
                <span className="toc-label">{entry.label}</span>
              </button>
            </div>
            {hasChildren && !isCollapsed ? renderItems(entry.children, depth + 1) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <div
        ref={backdropRef}
        className={`toc-backdrop${open ? ' is-open' : ''}`}
        onClick={onClose}
      />
      <aside ref={panelRef} className={`toc-panel${open ? ' is-open' : ''}`}>
        <div className="toc-header">
          <div className="toc-heading">
            <ListTree size={17} strokeWidth={1.8} />
            <span>Содержание</span>
          </div>
          <button
            type="button"
            className="icon-button subtle"
            onClick={onClose}
            title="Закрыть содержание"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>
        <div className="toc-scroll" ref={scrollRef}>
          {entries.length === 0 ? (
            <div className="toc-empty">
              <ListTree size={26} strokeWidth={1.4} />
              <p className="toc-empty-title">Оглавления нет</p>
              <p>
                {source === 'none'
                  ? 'В этом файле не нашлось заголовков, по которым можно построить содержание.'
                  : 'В документе нет пунктов для перехода.'}
              </p>
            </div>
          ) : (
            <>
              {source === 'pages' ? (
                <p className="toc-note">В этом PDF нет закладок — ниже все страницы.</p>
              ) : null}
              <nav>{renderItems(entries, 0)}</nav>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
