import { AlertCircle, BookOpen, FolderOpen, LockKeyhole, WifiOff } from 'lucide-react';

interface LandingProps {
  onOpenFile: () => void;
  error: string | null;
}

const FORMATS = ['PDF', 'DOCX', 'TXT', 'MD'];

export function Landing({ onOpenFile, error }: LandingProps) {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <BookOpen size={18} strokeWidth={1.9} />
          </span>
          <span className="brand-name">Читалка</span>
        </div>
      </header>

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
              <FolderOpen size={18} strokeWidth={1.9} aria-hidden="true" />
              Открыть файл
            </button>
            <span className="drop-hint">или перетащите файл в окно</span>
          </div>

          <ul className="format-list" aria-label="Поддерживаемые форматы">
            {FORMATS.map((format) => (
              <li key={format}>{format}</li>
            ))}
          </ul>

          {error ? (
            <div className="landing-error" role="alert">
              <AlertCircle size={17} strokeWidth={2} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        <div className="landing-art" aria-hidden="true">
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

      <footer className="landing-footer">
        <span>
          <LockKeyhole size={14} strokeWidth={1.8} aria-hidden="true" />
          Файлы не загружаются в сеть — всё происходит в вашем браузере
        </span>
        <span>
          <WifiOff size={14} strokeWidth={1.8} aria-hidden="true" />
          Работает офлайн
        </span>
      </footer>
    </div>
  );
}
