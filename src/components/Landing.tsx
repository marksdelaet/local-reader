import { useEffect, useRef } from 'react';
import { AlertCircle, BookOpen, FolderOpen, LockKeyhole, WifiOff, X } from './icons';
import { formatRecentOpened, type RecentFileMeta } from '../lib/recent-store';
import { formatFileSize } from '../lib/text';
import { installOverscrollGuard } from '../lib/touch';
import type { DocumentFormat } from '../lib/types';

interface LandingProps {
  onOpenFile: () => void;
  onOpenRecent: (id: string) => void;
  onRemoveRecent: (id: string) => void;
  onClearRecents: () => void;
  recents: RecentFileMeta[];
  error: string | null;
}

const FORMATS = ['PDF', 'DOCX', 'TXT', 'MD'];

const FORMAT_LABELS: Record<DocumentFormat, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
  md: 'MD',
};

export function Landing({
  onOpenFile,
  onOpenRecent,
  onRemoveRecent,
  onClearRecents,
  recents,
  error,
}: LandingProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    return installOverscrollGuard(element);
  }, []);

  return (
    <div className="landing">
      <header className="landing-header">
        <div className="brand">
          <span className="brand-mark">
            <BookOpen size={18} strokeWidth={1.9} />
          </span>
          <span className="brand-name">Читалка</span>
        </div>
      </header>

      <div className="landing-scroll" ref={scrollRef}>
        <main className="landing-main">
          <div className="landing-copy">
            <p className="eyebrow">Локальная читалка</p>
            <h1>Читайте без лишнего.</h1>
            <p className="landing-lead">
              PDF, DOCX, TXT и Markdown — в спокойном интерфейсе, с оглавлением, поиском по файлу и
              работой без интернета.
            </p>

            <div className="landing-actions">
              <button type="button" className="primary-button" onClick={onOpenFile}>
                <FolderOpen size={18} strokeWidth={1.9} />
                Открыть файл
              </button>
              <span className="drop-hint">или перетащите файл в окно</span>
            </div>

            <ul className="format-list">
              {FORMATS.map((format) => (
                <li key={format}>{format}</li>
              ))}
            </ul>

            {error ? (
              <div className="landing-error">
                <AlertCircle size={17} strokeWidth={2} />
                <span>{error}</span>
              </div>
            ) : null}
          </div>

          <div className="landing-art">
            <div className="paper-sheet paper-sheet-back" />
            <div className="paper-sheet paper-sheet-front">
              <div className="paper-kicker" />
              <div className="paper-title" />
              <div className="paper-line" style={{ width: '92%' }} />
              <div className="paper-line" style={{ width: '86%' }} />
              <div className="paper-line" style={{ width: '95%' }} />
              <div className="paper-line" style={{ width: '72%' }} />
              <div className="paper-gap" />
              <div className="paper-line" style={{ width: '90%' }} />
              <div className="paper-line" style={{ width: '94%' }} />
              <div className="paper-line" style={{ width: '64%' }} />
              <div className="paper-search">
                <span className="paper-search-dot" />
                <span className="paper-search-line" />
              </div>
            </div>
          </div>
        </main>

        {recents.length > 0 ? (
          <section className="recents">
            <div className="recents-heading">
              <div>
                <p className="recents-eyebrow">На этом устройстве</p>
                <h2>Недавние</h2>
              </div>
              <button type="button" className="recents-clear" onClick={onClearRecents}>
                Очистить
              </button>
            </div>
            <ul className="recents-list">
              {recents.map((item) => (
                <li key={item.id} className="recent-item">
                  <button
                    type="button"
                    className="recent-open"
                    onClick={() => onOpenRecent(item.id)}
                    title={`Открыть «${item.title}»`}
                  >
                    <span className="recent-format" data-format={item.format}>
                      {FORMAT_LABELS[item.format]}
                    </span>
                    <span className="recent-info">
                      <span className="recent-title">{item.title}</span>
                      <span className="recent-meta">
                        <span className="recent-file">{item.fileName}</span>
                        <span className="recent-dot">·</span>
                        <span>{formatFileSize(item.size)}</span>
                        <span className="recent-dot">·</span>
                        <span>{formatRecentOpened(item.openedAt)}</span>
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="recent-remove"
                    onClick={() => onRemoveRecent(item.id)}
                    title="Удалить из недавних"
                  >
                    <X size={16} strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <footer className="landing-footer">
        <span>
          <LockKeyhole size={14} strokeWidth={1.8} />
          Файлы не загружаются в сеть, а недавние хранятся только на этом устройстве
        </span>
        <span>
          <WifiOff size={14} strokeWidth={1.8} />
          Работает офлайн
        </span>
      </footer>
    </div>
  );
}
