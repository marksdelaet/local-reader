import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { UploadCloud } from './components/icons';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Landing } from './components/Landing';
import { LoadingOverlay, PwaNotice, Toast } from './components/Overlays';
import { Reader } from './components/Reader';
import { useRecentFiles } from './hooks/useRecentFiles';
import { useSettings } from './hooks/useSettings';
import { loadDocument } from './lib/formats';
import {
  getRecentFileAsFile,
  MAX_RECENT_FILE_BYTES,
  requestPersistentStorage,
  saveRecentFile,
} from './lib/recent-store';
import { formatFileSize } from './lib/text';
import { isStandalonePwa } from './lib/touch';
import type { LoadedDocument, LoadProgress } from './lib/types';

const ACCEPT_ATTR =
  '.pdf,.docx,.txt,.md,.markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown';

interface ToastState {
  id: number;
  message: string;
  tone: 'error' | 'info';
}

interface OpenFileOptions {
  recentId?: string;
}

export default function App() {
  const { settings, updateSettings, style } = useSettings();
  const { recents, refreshRecents, removeRecent, clearRecents } = useRecentFiles();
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

  const showToast = useCallback((message: string, tone: ToastState['tone']) => {
    toastCounterRef.current += 1;
    setToast({ id: toastCounterRef.current, message, tone });
  }, []);

  const persistRecent = useCallback(
    (file: File, loaded: LoadedDocument) => {
      void saveRecentFile(file, loaded)
        .then(async (result) => {
          if (result.saved) {
            await refreshRecents();
            return;
          }
          if (result.reason === 'too-large') {
            showToast(
              `Файл больше ${formatFileSize(MAX_RECENT_FILE_BYTES)} — не сохранён в «Недавние».`,
              'info',
            );
          } else if (result.reason === 'quota') {
            showToast('Не удалось сохранить файл в «Недавние»: недостаточно места.', 'info');
          }
        })
        .catch(() => undefined);
    },
    [refreshRecents, showToast],
  );

  const openFile = useCallback(
    async (file: File, options?: OpenFileOptions) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLandingError(null);
      setLoading({ label: 'Открываю документ…' });
      if (isStandalonePwa()) requestPersistentStorage();

      try {
        const loaded = await loadDocument(file, (progress) => {
          setLoading({ ...progress });
        });
        setDoc(loaded);
        setToast(null);
        setLoading(null);
        persistRecent(file, loaded);
      } catch (error) {
        setLoading(null);
        const message = error instanceof Error ? error.message : 'Не удалось открыть файл.';
        if (options?.recentId) {
          await removeRecent(options.recentId);
        }
        if (docRef.current) {
          showToast(message, 'error');
        } else {
          setLandingError(message);
        }
      } finally {
        loadingRef.current = false;
      }
    },
    [persistRecent, removeRecent, showToast],
  );

  const openRecent = useCallback(
    async (id: string) => {
      if (loadingRef.current) return;
      try {
        const file = await getRecentFileAsFile(id);
        if (!file) {
          await removeRecent(id);
          setLandingError('Сохранённый файл не найден в локальном хранилище и удалён из недавних.');
          return;
        }
        await openFile(file, { recentId: id });
      } catch {
        await removeRecent(id);
        setLandingError('Не удалось открыть файл из недавних. Запись удалена.');
      }
    },
    [openFile, removeRecent],
  );

  const goHome = useCallback(() => {
    setDoc(null);
    setLandingError(null);
    setToast(null);
    void refreshRecents();
  }, [refreshRecents]);

  const openFileRef = useRef(openFile);
  useEffect(() => {
    openFileRef.current = openFile;
  }, [openFile]);

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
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
          onGoHome={goHome}
        />
      ) : (
        <Landing
          onOpenFile={openFilePicker}
          onOpenRecent={(id) => void openRecent(id)}
          onRemoveRecent={(id) => void removeRecent(id)}
          onClearRecents={() => void clearRecents()}
          recents={recents}
          error={landingError}
        />
      )}

      <input ref={fileInputRef} type="file" hidden accept={ACCEPT_ATTR} onChange={handleFileInput} />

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
        <div className="drop-overlay">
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
