'use client';

// One track's daily practice as the sheets read it: GET /api/<track> on mount, again when he comes back to the
// window (from the practice site, most often) and at most once a minute while the tab is visible. A write (act)
// answers with the new view, which wins over any read that was already on its way.
import React from 'react';
import type { PracticeView, TrackId } from '@/lib/practice/types';

export interface PracticeHandle {
  view: PracticeView | null;                             // null while loading or when it failed
  error: string | null;
  reload: () => void;
  act: (body: Record<string, unknown>) => Promise<string | null>;   // POSTs, takes the returned view; resolves to an error sentence or null
}

type Envelope = { success?: boolean; data?: PracticeView; error?: unknown };
type Answer = { view: PracticeView } | { error: string };

async function call(trackId: TrackId, init?: RequestInit): Promise<Answer> {
  try {
    const response = await fetch(`/api/${trackId}`, { cache: 'no-store', ...init });
    const json = (await response.json()) as Envelope;
    if (json.success && json.data) return { view: json.data };
    return { error: typeof json.error === 'string' && json.error !== '' ? json.error : `The Journal answered ${response.status}.` };
  } catch {
    return { error: 'Could not reach the Journal.' };
  }
}

const EVERY = 60_000;

export function usePractice(trackId: TrackId): PracticeHandle {
  const [view, setView] = React.useState<PracticeView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const issued = React.useRef(0);     // every request takes the next number
  const shown = React.useRef(0);      // the number of the request whose answer is on screen
  const writing = React.useRef(0);    // writes on their way: a read that answers meanwhile may be from before them
  const lastRead = React.useRef(0);
  const alive = React.useRef(true);

  const load = React.useCallback(async () => {
    if (writing.current > 0) return;
    lastRead.current = Date.now();
    const n = ++issued.current;
    const answer = await call(trackId);
    if (!alive.current || n < shown.current || writing.current > 0) return;
    shown.current = n;
    if ('view' in answer) { setView(answer.view); setError(null); } else setError(answer.error);
  }, [trackId]);

  const act = React.useCallback(async (body: Record<string, unknown>): Promise<string | null> => {
    writing.current += 1;
    const n = ++issued.current;
    const answer = await call(trackId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    writing.current -= 1;
    if ('error' in answer) return answer.error;
    if (alive.current && n > shown.current) { shown.current = n; setView(answer.view); setError(null); }
    return null;
  }, [trackId]);

  React.useEffect(() => {
    alive.current = true;
    void load();
    // Focus and visibility often fire together: one read for both.
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - lastRead.current > 2000) void load(); };
    const tick = () => { if (document.visibilityState === 'visible' && Date.now() - lastRead.current >= EVERY - 5000) void load(); };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    const timer = window.setInterval(tick, EVERY);
    return () => {
      alive.current = false;
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      window.clearInterval(timer);
    };
  }, [load]);

  const reload = React.useCallback(() => { void load(); }, [load]);
  return React.useMemo(() => ({ view, error, reload, act }), [view, error, reload, act]);
}
