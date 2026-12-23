import { useCallback, useEffect, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Landing } from './components/Landing';
import { LoadingOverlay, PwaNotice, Toast } from './components/Overlays';
import { Reader } from './components/Reader';
import { useSettings } from './hooks/useSettings';
import { loadDocument } from './lib/formats';
import type { LoadedDocument, LoadProgress } from './lib/types';

const ACCEPT_ATTR =
  '.pdf,.docx,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown';

interface ToastState {
  id: number;
  message: string;
  tone: 'error' | 'info';
}

export default function App() {
  const { settings, updateSettings, style } = useSettings();
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [loading, setLoading] = useState<LoadProgress | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [dragging, setDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadingRef = useRef(false);
  const docRef = useRef<LoadedDocument | null>(null);
  const toastCounterRef = useRef(0);

  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  // Destroy the previous PDF worker/document once it is no longer displayed.
  useEffect(() => {
    if (doc?.kind !== 'pdf') return;
    return () => {
      void doc.pdf.loadingTask.destroy().catch(() => undefined);
    };
  }, [doc]);

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const openFile = useCallback(async (file: File) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLandingError(null);
    setLoading({ label: 'Открываю документ…' });

    try {
      const loaded = await loadDocument(file, (progress) => {
        setLoading({ ...progress });
      });
      setDoc(loaded);
      setToast(null);
      setLoading(null);
    } catch (error) {
      setLoading(null);
      const message = error instanceof Error ? error.message : 'Не удалось открыть файл.';
      if (docRef.current) {
        toastCounterRef.current += 1;
        setToast({ id: toastCounterRef.current, message, tone: 'error' });
      } else {
        setLandingError(message);
      }
    } finally {
      loadingRef.current = false;
    }
  }, []);

  const openFileRef = useRef(openFile);
  useEffect(() => {
    openFileRef.current = openFile;
  }, [openFile]);

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void openFile(file);
  };

  // Drag & drop anywhere in the window.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDragging(true);
    };
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) void openFileRef.current(file);
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);
  const dismissOffline = useCallback(() => setOfflineReady(false), [setOfflineReady]);
  const dismissRefresh = useCallback(() => setNeedRefresh(false), [setNeedRefresh]);
  const updateApp = useCallback(() => {
    void updateServiceWorker(true);
  }, [updateServiceWorker]);

  return (
    <div className="app" style={style}>
      {doc ? (
        <Reader
          key={doc.id}
          doc={doc}
          settings={settings}
          onUpdateSettings={updateSettings}
          onOpenFilePicker={openFilePicker}
        />
      ) : (
        <Landing onOpenFile={openFilePicker} error={landingError} />
      )}

      <input
        ref={fileInputRef}
        type="file"
        className="visually-hidden"
        accept={ACCEPT_ATTR}
        onChange={handleFileInput}
        tabIndex={-1}
        aria-hidden="true"
      />

      {loading ? (
        <LoadingOverlay label={loading.label} loaded={loading.loaded} total={loading.total} />
      ) : null}

      {toast ? (
        <Toast key={toast.id} message={toast.message} tone={toast.tone} onDismiss={dismissToast} />
      ) : null}

      <PwaNotice
        offlineReady={offlineReady}
        needRefresh={needRefresh}
        onUpdate={updateApp}
        onDismissOffline={dismissOffline}
        onDismissRefresh={dismissRefresh}
      />

      {dragging ? (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card">
            <UploadCloud size={34} strokeWidth={1.6} />
            <p>Отпустите файл, чтобы открыть</p>
            <span>PDF, DOCX, TXT или Markdown</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
