import { useCallback, useEffect, useState } from 'react';
import {
  clearRecentFiles,
  deleteRecentFile,
  listRecentFiles,
  type RecentFileMeta,
} from '../lib/recent-store';

export function useRecentFiles() {
  const [recents, setRecents] = useState<RecentFileMeta[]>([]);

  const refreshRecents = useCallback(async () => {
    const items = await listRecentFiles();
    setRecents(items);
  }, []);

  useEffect(() => {
    void refreshRecents();
  }, [refreshRecents]);

  const removeRecent = useCallback(async (id: string) => {
    await deleteRecentFile(id);
    setRecents((current) => current.filter((item) => item.id !== id));
  }, []);

  const clearRecents = useCallback(async () => {
    await clearRecentFiles();
    setRecents([]);
  }, []);

  return { recents, refreshRecents, removeRecent, clearRecents };
}
