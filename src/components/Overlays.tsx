import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, X } from './icons';

interface LoadingOverlayProps {
  label: string;
  loaded?: number;
  total?: number;
}

export function LoadingOverlay({ label, loaded, total }: LoadingOverlayProps) {
  const showProgress = typeof loaded === 'number' && typeof total === 'number' && total > 0;
  const percent = showProgress ? Math.min(100, Math.max(0, Math.round((loaded / total) * 100))) : null;

  return (
    <div className="loading-overlay">
      <div className="loading-card">
        <div className="spinner" />
        <div className="loading-text">
          <p className="loading-label">{label}</p>
          {showProgress ? (
            <>
              <div className="loading-progress">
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
    <div className={`toast toast-${tone}`}>
      {tone === 'error' ? <AlertCircle size={17} strokeWidth={2} /> : <CheckCircle2 size={17} strokeWidth={2} />}
      <span>{message}</span>
      <button type="button" className="toast-close" onClick={onDismiss} title="Скрыть уведомление">
        <X size={15} strokeWidth={2} />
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
      <div className="pwa-notice">
        <RefreshCw size={16} strokeWidth={2} />
        <span>Доступна новая версия читалки</span>
        <button type="button" className="pwa-notice-action" onClick={onUpdate}>
          Обновить
        </button>
        <button type="button" className="pwa-notice-close" onClick={onDismissRefresh} title="Отложить обновление">
          <X size={15} strokeWidth={2} />
        </button>
      </div>
    );
  }

  if (offlineReady) {
    return (
      <div className="pwa-notice">
        <CheckCircle2 size={16} strokeWidth={2} />
        <span>Готово: читалка работает офлайн</span>
        <button type="button" className="pwa-notice-close" onClick={onDismissOffline} title="Скрыть уведомление">
          <X size={15} strokeWidth={2} />
        </button>
      </div>
    );
  }

  return null;
}
