'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useMediaHub } from './context';
import {
  NEEDS_YOU_SHOWN,
  foldNeedsYou,
  needsYouItems,
  type NeedsYouItem,
} from './NeedsYouItems';

/** The amber foot line: things that need him. Nothing when all is fine. */
export function NeedsYou() {
  const hub = useMediaHub();
  const { data, downloads, busy, setTab, setLibraryView, openSheet, refreshImdb, retryJob } = hub;
  const onDisk = hub.tab === 'library' && hub.libraryView === 'disk';
  const { failedJobs, activeJobs, pendingJobs, imdbWaiting, imdbSyncing, stuckDownloads, titleOf } =
    hub;
  const items = useMemo(
    () =>
      needsYouItems({
        data,
        downloads,
        derived: {
          failedJobs,
          activeJobs,
          pendingJobs,
          imdbWaiting,
          imdbSyncing,
          stuckDownloads,
          titleOf,
        },
        onDisk,
      }),
    [
      onDisk,
      data,
      downloads,
      failedJobs,
      activeJobs,
      pendingJobs,
      imdbWaiting,
      imdbSyncing,
      stuckDownloads,
      titleOf,
    ],
  );
  const [open, setOpen] = useState(false);
  const short = items.length <= NEEDS_YOU_SHOWN;
  // Folded again once the list is short, so a new pile-up starts folded.
  useEffect(() => {
    if (short) setOpen(false);
  }, [short]);
  if (!items.length) return null;
  const { shown, more } = foldNeedsYou(items, open);

  // "N downloads need you" opens the Library on its On disk view, whatever view was open.
  const toOnDisk = () => {
    setLibraryView('disk');
    setTab('library');
    requestAnimationFrame(() =>
      document.getElementById('md-tabpanel')?.scrollIntoView({ block: 'start' }),
    );
  };
  const run = (item: NeedsYouItem) => {
    if (item.kind === 'connect' || item.kind === 'warning') void refreshImdb();
    else if (item.kind === 'failed' && item.job) void retryJob(item.job);
    else if (item.kind === 'downloads') toOnDisk();
    else if (item.kind === 'service') openSheet('services');
  };

  return (
    <section className="foot" aria-label="Needs you">
      {shown.map((item) =>
        item.whole ? (
          <button key={item.key} type="button" className="tx now ny" onClick={() => run(item)}>
            <span className="dot now" aria-hidden="true" />
            {item.text}
          </button>
        ) : (
          <span key={item.key} className="ny" title={item.title}>
            <span className="ny-say">
              <span className="dot now" aria-hidden="true" />
              <span>{item.text}</span>
            </span>
            {item.action && (
              <button
                type="button"
                className="tx now"
                disabled={busy || item.blocked}
                onClick={() => run(item)}
              >
                {item.action}
              </button>
            )}
          </span>
        ),
      )}
      {more > 0 && (
        <button type="button" className="tx" aria-expanded={false} onClick={() => setOpen(true)}>
          and {more.toLocaleString('en-US')} more
        </button>
      )}
    </section>
  );
}
