import { useEffect, useState } from 'react';
import type { OfflineDraft } from '../types/pfr.ts';

const DRAFT_STORAGE_KEY = 'pfr_offline_sos_drafts';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function loadOfflineDrafts(): OfflineDraft[] {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OfflineDraft[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineDraft(draft: OfflineDraft): OfflineDraft[] {
  const next = [draft, ...loadOfflineDrafts()].slice(0, 10);
  window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeOfflineDraft(draftId: string): OfflineDraft[] {
  const next = loadOfflineDrafts().filter((d) => d.draft_id !== draftId);
  window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
  return next;
}
