import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';

export type SearchStatus = 'idle' | 'indexing' | 'no-text' | 'ready';

interface SearchBarProps {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  status: SearchStatus;
  indexProgress?: { processed: number; total: number };
  totalMatches: number;
  currentIndex: number;
  onNext: () => void;
  onPrev: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

export function SearchBar({
  open,
  onOpen,
  onClose,
  query,
  onQueryChange,
  status,
  indexProgress,
  totalMatches,
  currentIndex,
  onNext,
  onPrev,
  inputRef,
}: SearchBarProps) {
  const fabRef = useRef<HTMLButtonElement>(null);
  const hasQuery = query.trim().length > 0;
  const hasMatches = totalMatches > 0 && currentIndex >= 0;

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, inputRef]);

  const closeAndRestoreFocus = () => {
    onClose();
    requestAnimationFrame(() => fabRef.current?.focus({ preventScroll: true }));
  };

  const statusText = (() => {
    if (!hasQuery) return '';
    if (status === 'indexing') {
      return indexProgress && indexProgress.total > 0
        ? `Индексация… ${indexProgress.processed}/${indexProgress.total}`
        : 'Индексация…';
    }
    if (status === 'no-text') return 'Нет текстового слоя';
    if (status === 'ready') {
      return totalMatches === 0 ? 'Не найдено' : `${currentIndex + 1} из ${totalMatches}`;
    }
    return '';
  })();

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!hasMatches) return;
      if (event.shiftKey) onPrev();
      else onNext();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeAndRestoreFocus();
    }
  };

  if (!open) {
    return (
      <button
        ref={fabRef}
        type="button"
        className="search-fab"
        onClick={onOpen}
        aria-label="Поиск по документу"
        title="Поиск по документу"
        aria-expanded={false}
      >
        <Search size={19} strokeWidth={1.9} aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className="search-bar"
      role="search"
      aria-label="Поиск по документу"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeAndRestoreFocus();
        }
      }}
    >
      <Search size={18} strokeWidth={1.9} className="search-bar-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        className="search-input"
        type="search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={handleInputKeyDown}
        placeholder="Поиск по файлу"
        aria-label="Поиск по файлу"
        aria-controls="reader-scroll"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
      />
      <span
        className={`search-status${hasQuery && status === 'ready' && totalMatches === 0 ? ' is-empty' : ''}`}
        aria-live="polite"
        role="status"
      >
        {statusText}
      </span>
      <div className="search-actions">
        <button
          type="button"
          className="search-nav"
          onClick={onPrev}
          disabled={!hasMatches}
          aria-label="Предыдущее совпадение"
          title="Предыдущее (Shift+Enter)"
        >
          <ChevronUp size={17} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="search-nav"
          onClick={onNext}
          disabled={!hasMatches}
          aria-label="Следующее совпадение"
          title="Следующее (Enter)"
        >
          <ChevronDown size={17} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <span className="search-divider" aria-hidden="true" />
      <button
        type="button"
        className="search-close"
        onClick={closeAndRestoreFocus}
        aria-label="Закрыть поиск"
        title="Закрыть (Esc)"
      >
        <X size={17} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
