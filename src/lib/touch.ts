const HORIZONTAL_SCROLLER_SELECTOR = 'pre, .table-wrap, [data-hscroll]';

function isHorizontalScroller(target: EventTarget | null, scroller: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const element = target.closest<HTMLElement>(HORIZONTAL_SCROLLER_SELECTOR);
  return Boolean(element && scroller.contains(element) && element.scrollWidth > element.clientWidth + 1);
}

/**
 * Prevents rubber-banding at the top/bottom of a scroll container and sideways page panning.
 * Inner code blocks and tables keep their own horizontal scrolling.
 */
export function installOverscrollGuard(scroller: HTMLElement): () => void {
  let startX = 0;
  let startY = 0;
  let allowHorizontal = false;

  const handleStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      allowHorizontal = false;
      return;
    }
    const touch = event.touches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    allowHorizontal = isHorizontalScroller(event.target, scroller);
  };

  const handleMove = (event: TouchEvent) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) {
      // A rightward drag from the left edge belongs to the TOC drawer, even over a code block.
      if (!allowHorizontal || (dx > 0 && startX <= 32)) event.preventDefault();
      return;
    }
    if (Math.abs(dy) <= Math.abs(dx) || dy === 0) return;

    const atTop = scroller.scrollTop <= 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    if ((dy > 0 && atTop) || (dy < 0 && atBottom)) {
      event.preventDefault();
    }
  };

  scroller.addEventListener('touchstart', handleStart, { passive: true });
  scroller.addEventListener('touchmove', handleMove, { passive: false });

  return () => {
    scroller.removeEventListener('touchstart', handleStart);
    scroller.removeEventListener('touchmove', handleMove);
  };
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return (
    navigatorWithStandalone.standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
  );
}
