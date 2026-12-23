import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ListTree, X } from 'lucide-react';
import {
  findTocPath,
  type TocEntry,
  type TocSource,
} from '../lib/toc';

interface TocPanelProps {
  entries: TocEntry[];
  activeId: string | null;
  source: TocSource;
  open: boolean;
  onClose: () => void;
  onSelect: (entry: TocEntry) => void;
}

export function TocPanel({ entries, activeId, source, open, onClose, onSelect }: TocPanelProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const activePath = useMemo(() => {
    const path = findTocPath(entries, activeId);
    return new Set(path.slice(0, -1).map((entry) => entry.id));
  }, [entries, activeId]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const toggle = (id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderItems = (items: TocEntry[], depth: number) => (
    <ul className="toc-list" role="list">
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
                  aria-label={isCollapsed ? `Развернуть «${entry.label}»` : `Свернуть «${entry.label}»`}
                  aria-expanded={!isCollapsed}
                >
                  <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : (
                <span className="toc-toggle-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                className="toc-link"
                onClick={() => onSelect(entry)}
                disabled={disabled}
                aria-current={isActive ? 'location' : undefined}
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
      {open ? <button type="button" className="toc-backdrop" aria-label="Закрыть содержание" onClick={onClose} /> : null}
      <aside
        id="toc-panel"
        className={`toc-panel${open ? ' is-open' : ''}`}
        aria-label="Содержание"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="toc-header">
          <div className="toc-heading">
            <ListTree size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>Содержание</span>
          </div>
          <button type="button" className="icon-button subtle" onClick={onClose} aria-label="Закрыть содержание" title="Закрыть">
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <div className="toc-scroll">
          {entries.length === 0 ? (
            <div className="toc-empty">
              <ListTree size={26} strokeWidth={1.4} aria-hidden="true" />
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
              <nav aria-label="Оглавление документа">{renderItems(entries, 0)}</nav>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
