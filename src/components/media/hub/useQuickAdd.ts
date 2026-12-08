'use client';
// The quick add ("Add from memory") of src/components/media/QuickAdd.tsx, lifted into hooks so
// the field can show its states. The rules are QuickAdd's, unchanged: poll the inbox only while
// OpenClaw reads, a confirmed match reloads the library, a pick's settings start from what he
// said and otherwise from how the title already sits in his library.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AddStatus, InboxView, Settings } from '@/lib/media/inbox';
import type { MediaApi } from './types';

export type Pending = InboxView['pending'][number];
export type Unmatched = InboxView['unmatched'][number];
export type InboxAct = (path: string, body: unknown) => Promise<boolean>;

export const STATUS_LABEL: Record<AddStatus, string> = {
  finished: 'Finished',
  watching: 'Watching',
  want: 'Want to watch',
  none: 'Just add',
};
export const STATUSES: readonly AddStatus[] = ['finished', 'watching', 'want', 'none'];

/** How often the inbox is read again while OpenClaw has something to read. */
export const INBOX_POLL_MS = 3000;

export interface QuickAdd {
  inbox?: InboxView;
  busy: boolean;
  /** POST an inbox action; a confirmed match also reloads the library and says what was added. */
  act: InboxAct;
  /** Hand text to OpenClaw. True when it was queued. */
  submit: (text: string) => Promise<boolean>;
  /** Matches to confirm plus readings that matched nothing. */
  waiting: number;
  /** Something waits on him: a match to confirm, nothing matched, or it could not be read. */
  needsYou: boolean;
  /** Something to show at all: the above, or OpenClaw still reading. */
  active: boolean;
}

export function useQuickAdd({
  api,
  onLibraryChanged,
  onAdded,
  onError,
}: {
  api: MediaApi;
  onLibraryChanged: () => void;
  onAdded: (title: string) => void;
  onError: (e: unknown, fallback: string) => void;
}): QuickAdd {
  const [inbox, setInbox] = useState<InboxView>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setInbox(await api<InboxView>('/inbox'));
    } catch {
      // The page shows its own load errors; the field just waits for the next poll.
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  // Poll only while OpenClaw has something to read.
  const reading = inbox?.reading.length || 0;
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void load(), INBOX_POLL_MS);
    return () => clearInterval(t);
  }, [reading, load]);

  const act = useCallback<InboxAct>(
    async (path, body) => {
      setBusy(true);
      try {
        const data = await api<InboxView | { title: string; inbox: InboxView }>(path, body);
        if ('inbox' in data) {
          setInbox(data.inbox);
          onAdded(data.title);
          onLibraryChanged();
        } else setInbox(data);
        return true;
      } catch (e) {
        onError(e, 'That did not work. Try again.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [api, onAdded, onLibraryChanged, onError],
  );
  const submit = useCallback(
    async (text: string) => {
      if (!text.trim() || busy) return false;
      return act('/inbox/add', { text });
    },
    [act, busy],
  );

  const waiting = (inbox?.pending.length || 0) + (inbox?.unmatched.length || 0);
  const needsYou = waiting > 0 || (inbox?.failed.length || 0) > 0;
  return { inbox, busy, act, submit, waiting, needsYou, active: needsYou || reading > 0 };
}

/** What you just said wins; otherwise keep how it already sits in your library. */
export function startSettings(p: Pending, pick: string): Settings {
  const known = p.known[pick] || {};
  return {
    status: p.settings.status !== 'none' ? p.settings.status : known.status || 'none',
    favorite: p.settings.favorite || !!known.favorite,
    download: p.settings.download || !!known.download,
  };
}

/** Confirming writes to IMDb when it marks a title finished, or puts a new one on the Watchlist. */
export function savesToImdb(p: Pending, pick: string, settings: Settings) {
  return (
    (settings.status === 'finished' && p.known[pick]?.status !== 'finished') ||
    (settings.status === 'want' && !p.known[pick]?.status)
  );
}

/** The settings in words, for the one line under a match: "just add, keep on disk". */
export function settingsWords(s: Settings) {
  return [
    STATUS_LABEL[s.status].toLowerCase(),
    s.favorite ? 'favorite' : '',
    s.download ? 'keep on disk' : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** One match being confirmed: the chosen candidate and its settings (QuickAdd's PendingCard state). */
export function usePendingChoice(p: Pending) {
  const [pick, setPick] = useState(p.candidates[0].id);
  const [settings, setSettings] = useState<Settings>(() => startSettings(p, p.candidates[0].id));
  // Once he changes a setting, choosing another candidate keeps his settings.
  const touched = useRef(false);
  const choose = (id: string) => {
    setPick(id);
    if (!touched.current) setSettings(startSettings(p, id));
  };
  const set = (patch: Partial<Settings>) => {
    touched.current = true;
    setSettings((s) => ({ ...s, ...patch }));
  };
  const picked = p.candidates.find((c) => c.id === pick) || p.candidates[0];
  return {
    pick,
    picked,
    settings,
    choose,
    set,
    inLibrary: !!p.known[pick],
    toImdb: savesToImdb(p, pick, settings),
  };
}
