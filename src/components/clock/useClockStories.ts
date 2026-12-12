'use client';

import React from 'react';
import type { ClockStoriesView } from '@/lib/clock-stories/types';

const REFRESH_MS = 10 * 60 * 1000;

/**
 * The stories under the phone clock while it is open: read when it opens and every ten minutes after. A failed read
 * keeps what was shown before (none at first), so the clock falls back to its plain face rather than an error.
 */
export function useClockStories(open: boolean): ClockStoriesView | null {
  const [view, setView] = React.useState<ClockStoriesView | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    const controller = new AbortController();
    const read = () => {
      fetch('/api/clock/stories', { cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { success?: boolean; data?: ClockStoriesView } | null) => {
          if (!alive || !body?.success || !body.data || !Array.isArray(body.data.stories)) return;
          setView(body.data);
        })
        .catch(() => {
          // The plain clock stays; the next read may work.
        });
    };
    read();
    const interval = window.setInterval(read, REFRESH_MS);
    return () => {
      alive = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [open]);

  return view;
}
