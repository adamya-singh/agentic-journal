'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { YouTubeSummary } from '@/lib/media/youtube-store';
import { useMediaHub } from './context';
import { LibraryPoster } from './LibraryPoster';
import {
  FORMAT_OPTIONS,
  LIBRARY_VIEWS,
  MARKED_OPTIONS,
  filtersIdle,
  libraryLine,
  storageDetail,
  titleFacts,
  viewTitles,
  watchedGroups,
  watchedLine,
  type LibraryFilters,
  type LibraryView,
  type Marked,
  type TitleGroup,
} from './LibraryView';
import { OnDisk } from './OnDisk';
import type { MediaFormat } from './types';

const PAGE = 60;
const LIKED_HELP =
  'Liked = your IMDb rating of 7–10, or a ranking score of 7+ for YouTube videos. Favorites, Watching and On disk are yours alone and never go to IMDb.';

/** The Library tab body: the view row, then the view. */
export function LibraryTab() {
  const hub = useMediaHub();
  const { data, query, openTitle, rankOf, pendingTier, isLiked, ranked, rankLeft } = hub;
  const { unsynced, ratingJobs, openRanker, act, busy, api, openSheet } = hub;
  // The view lives in the hub, so "N downloads need you" can land on On disk from anywhere.
  const { libraryView: view, setLibraryView: setView } = hub;
  const [format, setFormat] = useState<MediaFormat>('all');
  const [marked, setMarked] = useState<Marked>('all');
  const [limit, setLimit] = useState(PAGE);
  const [undecided, setUndecided] = useState<number>();
  const tabRefs = useRef<Partial<Record<LibraryView, HTMLButtonElement | null>>>({});

  useEffect(() => setLimit(PAGE), [view, format, marked, query]);
  // The YouTube intake's own summary says how many videos are still undecided.
  useEffect(() => {
    if (format !== 'youtube') return;
    let live = true;
    api<YouTubeSummary>('/youtube')
      .then((s) => live && setUndecided(s.pending))
      .catch(() => live && setUndecided(undefined));
    return () => {
      live = false;
    };
  }, [format, api]);

  const filters: LibraryFilters = useMemo(
    () => ({ query, format, marked }),
    [query, format, marked],
  );
  const idle = filtersIdle(filters);
  const ctx = useMemo(() => ({ isLiked, rankOf, pendingTier }), [isLiked, rankOf, pendingTier]);
  const titles = useMemo(
    () => (data && view !== 'disk' ? viewTitles(data.library, view, filters, ctx) : []),
    [data, view, filters, ctx],
  );

  const onTabKey = (e: React.KeyboardEvent) => {
    const ids = LIBRARY_VIEWS.map((v) => v.id);
    const i = ids.indexOf(view);
    const to =
      e.key === 'ArrowRight'
        ? ids[(i + 1) % ids.length]
        : e.key === 'ArrowLeft'
          ? ids[(i + ids.length - 1) % ids.length]
          : e.key === 'Home'
            ? ids[0]
            : e.key === 'End'
              ? ids[ids.length - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    setView(to);
    tabRefs.current[to]?.focus();
  };

  if (!data) return <p className="ln">Loading your media…</p>;

  const shown = titles.slice(0, limit);
  const rest = titles.length - shown.length;
  const line = (t: (typeof titles)[number]) =>
    view === 'watched' ? watchedLine(t, ctx) : titleFacts(t);
  const groups: TitleGroup[] =
    view === 'watched' && idle
      ? watchedGroups(shown, ctx, data.ranking.skipped)
      : [{ key: 'all', label: '', titles: shown }];
  const s = (n: number, one: string, many: string) =>
    `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

  return (
    <div className="s24">
      <div className="lib-vrow">
        <div role="tablist" aria-label="Library view" className="tbs" onKeyDown={onTabKey}>
          {LIBRARY_VIEWS.map((v) => (
            <button
              key={v.id}
              ref={(el) => {
                tabRefs.current[v.id] = el;
              }}
              type="button"
              role="tab"
              id={`lib-tab-${v.id}`}
              aria-controls="lib-view"
              aria-selected={view === v.id}
              tabIndex={view === v.id ? 0 : -1}
              className="tb"
              onClick={() => setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="lib-ctl">
          {view === 'watched' && (
            <>
              {ratingJobs.length > 0 && (
                <span className="ln" role="status">
                  Saving {s(ratingJobs.length, 'score', 'scores')} to IMDb
                </span>
              )}
              {unsynced.length > 0 && !rankLeft && (
                <button
                  type="button"
                  className="tx"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      '/ranking/sync',
                      {},
                      'Scores queued for IMDb. They save one at a time in the background.',
                    )
                  }
                >
                  Send {s(unsynced.length, 'score', 'scores')} to IMDb
                </button>
              )}
              <button type="button" className="tx" onClick={() => openRanker()}>
                {rankLeft
                  ? `Rank titles · ${rankLeft.toLocaleString('en-US')} waiting`
                  : 'Rank titles'}
              </button>
            </>
          )}
          <label htmlFor="lib-format" className="vh">
            Format
          </label>
          <select
            id="lib-format"
            className="qs"
            value={format}
            onChange={(e) => setFormat(e.target.value as MediaFormat)}
          >
            {FORMAT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <label htmlFor="lib-marked" className="vh">
            Marked
          </label>
          <select
            id="lib-marked"
            className="qs"
            title={LIKED_HELP}
            value={marked}
            onChange={(e) => setMarked(e.target.value as Marked)}
          >
            {MARKED_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div role="tabpanel" id="lib-view" aria-labelledby={`lib-tab-${view}`} className="s40">
        {format === 'youtube' && !!undecided && (
          <p className="ln lib-say">
            {s(undecided, 'video', 'videos')} from your YouTube history{' '}
            {undecided === 1 ? 'is' : 'are'} undecided.{' '}
            <button type="button" className="tx" onClick={() => openSheet('youtube')}>
              Decide
            </button>
          </p>
        )}
        {view === 'watched' && (
          <p className="ln">
            {ranked.length
              ? `${s(ranked.length, 'title', 'titles')} ranked. Scores go to IMDb as your ratings.`
              : 'Sort what you have watched into S, A, B and C, then a few head-to-head picks set the exact order.'}
          </p>
        )}
        {view === 'disk' ? (
          <OnDisk filters={filters} idle={idle} />
        ) : titles.length ? (
          <>
            {groups.map((g) => (
              <section key={g.key} className="s16" aria-label={g.label || undefined}>
                {g.label && <h3 className="lb">{g.label}</h3>}
                <div className="pgrid">
                  {g.titles.map((t) => (
                    <LibraryPoster key={t.id} title={t} line={line(t)} onOpen={openTitle} />
                  ))}
                </div>
              </section>
            ))}
            {rest > 0 && (
              <button
                type="button"
                className="tx lib-more"
                onClick={() => setLimit((n) => n + PAGE)}
              >
                Show {Math.min(PAGE, rest).toLocaleString('en-US')} more
              </button>
            )}
          </>
        ) : (
          <p className="ln">
            {marked === 'liked'
              ? 'Rate the titles you enjoyed on IMDb to build your liked collection.'
              : 'No media matches these filters.'}
          </p>
        )}
      </div>
    </div>
  );
}

/** The line under the header: counts, storage, and the 2px storage track. */
export function LibraryLine() {
  const { data, downloads, isLiked } = useMediaHub();
  if (!data) return null;
  const incomplete = Object.values(data.coverage).some((c) => c && !c.complete);
  const storage = downloads?.storage;
  const used =
    storage && storage.budgetBytes > 0
      ? Math.min(100, Math.round((storage.usedBytes / storage.budgetBytes) * 100))
      : undefined;
  return (
    <>
      <p className="ln">
        {libraryLine(data.library.length, downloads, data.library.filter(isLiked).length)}
        {downloads && <span className="vh">. {storageDetail(downloads)}</span>}
        {incomplete && (
          <span>{' · '}Some IMDb lists are incomplete. Counts reflect imported titles.</span>
        )}
      </p>
      {downloads && used !== undefined && (
        <span className="trk lib-trk" title={storageDetail(downloads)} aria-hidden="true">
          <span style={{ width: `${used}%` }} />
        </span>
      )}
    </>
  );
}
