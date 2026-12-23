const ALL_HIGHLIGHT = 'reader-search';
const CURRENT_HIGHLIGHT = 'reader-search-current';

interface HighlightRegistryLike {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

function getRegistry(): HighlightRegistryLike | null {
  if (typeof CSS === 'undefined') return null;
  const registry = (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights;
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registry || typeof HighlightCtor !== 'function') return null;
  return registry;
}

export function supportsCssHighlights(): boolean {
  return getRegistry() !== null;
}

export function clearSearchHighlights(clearSelection = true): void {
  const registry = getRegistry();
  if (registry) {
    registry.delete(ALL_HIGHLIGHT);
    registry.delete(CURRENT_HIGHLIGHT);
  }
  if (clearSelection && typeof window !== 'undefined' && window.getSelection) {
    const selection = window.getSelection();
    if (selection) selection.removeAllRanges();
  }
}

/** Applies highlights without mutating the document. Falls back to a native selection. */
export function applySearchHighlights(allRanges: Range[], currentRanges: Range[]): void {
  const registry = getRegistry();
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;

  if (registry && HighlightCtor) {
    try {
      if (allRanges.length > 0) {
        registry.set(ALL_HIGHLIGHT, new HighlightCtor(...allRanges));
      } else {
        registry.delete(ALL_HIGHLIGHT);
      }
      if (currentRanges.length > 0) {
        registry.set(CURRENT_HIGHLIGHT, new HighlightCtor(...currentRanges));
      } else {
        registry.delete(CURRENT_HIGHLIGHT);
      }
    } catch {
      // A Range may reference a detached node after a page re-render; the next render fixes it.
    }
    return;
  }

  if (typeof window === 'undefined' || !window.getSelection) return;
  const selection = window.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  if (currentRanges.length === 0) return;

  const first = currentRanges[0];
  const last = currentRanges[currentRanges.length - 1];
  try {
    const combined = document.createRange();
    combined.setStart(first.startContainer, first.startOffset);
    combined.setEnd(last.endContainer, last.endOffset);
    selection.addRange(combined);
  } catch {
    try {
      selection.addRange(first);
    } catch {
      // Ignore detached ranges.
    }
  }
}
