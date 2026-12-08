'use client';
// The Unwind view and the library folder's files, shared by the Unwind tab, its line under the
// header and the files sheet. One small store so the three read one copy and a match made in the
// sheet shows in the tab at once.
import { useSyncExternalStore } from 'react';
import { feedApi } from '@/components/media/feed/api';
import type { UnwindView } from '@/lib/media/unwind-view';

/** What `GET /api/media/unwind/library` returns. */
export interface UnwindLibrary {
  unmatched: {
    id: string;
    rel: string;
    guess?: { title: string; season?: number; number?: number; year?: string };
    status: string;
  }[];
  failed: { id: string; rel: string; error?: string }[];
  preparing: number;
  ready: number;
}

/** A hit from `GET /api/media/unwind/search`. */
export interface UnwindHit {
  id: string;
  kind: 'series' | 'film';
  title: string;
  year?: string;
  poster?: string;
  network?: string;
}

interface UnwindState {
  view?: UnwindView;
  lib?: UnwindLibrary;
  /** The last load failed and nothing is on screen yet. */
  failed: boolean;
}

let state: UnwindState = { failed: false };
let inflight: Promise<void> | undefined;
const subs = new Set<() => void>();

function set(change: Partial<UnwindState>) {
  state = { ...state, ...change };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const snapshot = () => state;

/** Load the view and the library files. Concurrent calls share one request; throws on failure. */
export function loadUnwind(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const [view, lib] = await Promise.all([
        feedApi<UnwindView>('unwind'),
        feedApi<UnwindLibrary>('unwind/library').catch(() => undefined),
      ]);
      set({ view, lib, failed: false });
    } catch (e) {
      if (!state.view) set({ failed: true });
      throw e;
    } finally {
      inflight = undefined;
    }
  })();
  return inflight;
}

/** Put a view an Unwind POST returned on screen. */
export function setUnwindView(view: UnwindView) {
  set({ view, failed: false });
}

/** Reload only the library folder's files. */
export async function loadUnwindLibrary(): Promise<void> {
  const lib = await feedApi<UnwindLibrary>('unwind/library');
  set({ lib });
}

export function useUnwind(): UnwindState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export const watchHref = (id: string, key?: string) =>
  `/media/unwind/watch?id=${encodeURIComponent(id)}${key ? `&ep=${encodeURIComponent(key)}` : ''}`;
