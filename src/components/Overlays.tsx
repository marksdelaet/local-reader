import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react';

interface LoadingOverlayProps {
  label: string;
  loaded?: number;
  total?: number;
}

export function LoadingOverlay({ label, loaded, total }: LoadingOverlayProps) {
  const showProgress = typeof loaded === 'number' && typeof total === 'number' && total > 0;
  const percent = showProgress ? Math.min(100, Math.max(0, Math.round((loaded / total) * 100))) : null;

  return (
    <div className="loading-overlay" role="status" aria-live="polite">
      <div className="loading-card">
        <div className="spinner" aria-hidden="true" />
        <div className="loading-text">
          <p className="loading-label">{label}</p>
          {showProgress ? (
            <>
              <div className="loading-progress" aria-hidden="true">
                <span style={{ width: `${percent}%` }} />
              </div>
              <p className="loading-meta">{percent}%</p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface ToastProps {
  message: string;
  tone?: 'error' | 'info';
  onDismiss: () => void;
}

export function Toast({ message, tone = 'error', onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  return (
    <div className={`toast toast-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' ? (
        <AlertCircle size={17} strokeWidth={2} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={17} strokeWidth={2} aria-hidden="true" />
      )}
      <span>{message}</span>
      <button type="button" className="toast-close" onClick={onDismiss} aria-label="Скрыть уведомление">
        <X size={15} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

interface PwaNoticeProps {
  offlineReady: boolean;
  needRefresh: boolean;
  onUpdate: () => void;
  onDismissOffline: () => void;
  onDismissRefresh: () => void;
}

export function PwaNotice({
  offlineReady,
  needRefresh,
  onUpdate,
  onDismissOffline,
  onDismissRefresh,
}: PwaNoticeProps) {
  useEffect(() => {
    if (!offlineReady) return;
    const timer = window.setTimeout(onDismissOffline, 5000);
    return () => window.clearTimeout(timer);
  }, [offlineReady, onDismissOffline]);

  if (needRefresh) {
    return (
      <div className="pwa-notice" role="status">
        <RefreshCw size={16} strokeWidth={2} aria-hidden="true" />
        <span>Доступна новая версия читалки</span>
        <button type="button" className="pwa-notice-action" onClick={onUpdate}>
          Обновить
        </button>
        <button type="button" className="pwa-notice-close" onClick={onDismissRefresh} aria-label="Отложить обновление">
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (offlineReady) {
    return (
      <div className="pwa-notice" role="status">
        <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
        <span>Готово: читалка работает офлайн</span>
        <button type="button" className="pwa-notice-close" onClick={onDismissOffline} aria-label="Скрыть уведомление">
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return null;
}
