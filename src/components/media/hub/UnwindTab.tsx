'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { feedApi, type FeedCard, type FeedFilter } from '@/components/media/feed/api';
import { useFeed } from '@/components/media/feed/useFeed';
import type { Bucket, ShowCard, UnwindView } from '@/lib/media/unwind-view';
import { useMediaHub } from './context';
import { Theater } from './Theater';
import { UnwindClips, type ClipSource } from './UnwindClips';
import { titleFacts } from './LibraryView';
import { loadUnwind, setUnwindView, useUnwind } from './UnwindData';
import { UnwindPick } from './UnwindPick';
import { UnwindPoster } from './UnwindPoster';

const BUCKET_KEY = 'media-unwind:bucket';
const BUCKETS: { value: Bucket; label: string }[] = [
  { value: '30', label: '30 min' },
  { value: '60', label: '1 hour' },
  { value: '120', label: '2 hours +' },
  { value: 'clips', label: 'Just clips' },
];
/** What a row shows until its "Show all": one line of posters, one line of clips. */
const POSTERS = 6;
const CLIPS = 3;
/** The clips row's key among the rows opened with "Show all" (it shows first). */
const CLIPS_ROW = 'Clips for in between';

const live = (c: FeedCard) => c.state !== 'down' && c.state !== 'skipped';

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The first clause of a reason, for a poster's one line. */
const firstClause = (why?: string) => why?.split(/[.;:—–]/)[0]?.trim() || '';

/** About 90 characters of the taste card's summary, cut on a word, lower-cased to follow a colon. */
function tasteExcerpt(summary: string, max = 90) {
  let s = summary.trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const sentence = s.match(/^.*?[.!?](\s|$)/)?.[0].trim();
  if (sentence && sentence.length <= max) s = sentence;
  let cut = false;
  if (s.length > max) {
    s = s.slice(0, max).replace(/\s+\S*$/, '');
    cut = true;
  }
  s = s.replace(/[\s.,;:!?—–-]+$/, '');
  if (/^[A-Z][a-z]/.test(s)) s = s[0].toLowerCase() + s.slice(1);
  return `${s}${cut ? '…' : ''}`;
}

/** A row's "Show all N" at the right of its label; "Show fewer" once open. */
function ShowAll({ n, open, onToggle }: { n: number; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="tx" aria-expanded={open} onClick={onToggle}>
      {open ? 'Show fewer' : `Show all ${n.toLocaleString()}`}
    </button>
  );
}

/** The line under the header while Unwind is selected. */
export function UnwindLine() {
  const { view } = useUnwind();
  const { openTuned } = useMediaHub();
  const excerpt = view ? tasteExcerpt(view.taste.summary) : '';
  return (
    <p className="ln uw-line">
      <span>{excerpt ? `Tuned to your taste card: ${excerpt}.` : 'Tuned to your taste card.'}</span>
      <button type="button" className="tx" onClick={openTuned}>
        How it is tuned
      </button>
    </p>
  );
}

/** The Unwind tab body: its groups as siblings (the shell stacks them 56px apart). */
export function UnwindTab() {
  const hub = useMediaHub();
  const { data, notify, report, openTitle, openSheet, sheet, version, setFeedUrl, posterOf } = hub;
  const { view, lib, failed } = useUnwind();
  const [bucket, setBucket] = useState<Bucket>('30');
  const [busy, setBusy] = useState(false);
  // The rows opened with "Show all", by label.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggleRow = (label: string) =>
    setOpened((o) => {
      const n = new Set(o);
      if (n.has(label)) n.delete(label);
      else n.add(label);
      return n;
    });
  // The clips' controls start from the page's address (an old /media/feed?track=unwind link).
  const start = hub.feedUrl.unwind;
  const [show, setShowState] = useState<FeedFilter>(start.show);
  const [source, setSourceState] = useState<ClipSource>(
    start.source === 'imdb' ? 'all' : start.source,
  );
  const [theater, setTheaterState] = useState<number | null>(null);
  const feed = useFeed({
    compass: 'taste',
    filter: show,
    source: source === 'all' ? undefined : source,
  });
  const tabRefs = useRef<Partial<Record<Bucket, HTMLButtonElement | null>>>({});
  const setShow = (v: FeedFilter) => {
    setShowState(v);
    setFeedUrl('unwind', { show: v });
  };
  const setSource = (v: ClipSource) => {
    setSourceState(v);
    setFeedUrl('unwind', { source: v });
  };
  const setTheater = (i: number | null) => {
    setTheaterState(i);
    setFeedUrl('unwind', { theater: i !== null });
  };

  const load = useCallback(
    () => loadUnwind().catch((e) => report(e, 'Unwind could not be loaded.')),
    [report],
  );
  // Something added in the field (a show, a link, a quick add) shows without leaving the tab.
  const { reload: reloadClips } = feed;
  const seenVersion = useRef(version);
  useEffect(() => {
    if (seenVersion.current === version) return;
    seenVersion.current = version;
    void load();
    void reloadClips();
  }, [version, load, reloadClips]);
  useEffect(() => {
    void load();
    try {
      const b = localStorage.getItem(BUCKET_KEY);
      if (BUCKETS.some((c) => c.value === b)) setBucket(b as Bucket);
    } catch {
      /* Private window. */
    }
  }, [load]);
  // A sheet (taste card, files) may have changed what Unwind shows: reload when it closes.
  const lastSheet = useRef(sheet);
  useEffect(() => {
    if (lastSheet.current && !sheet) void load();
    lastSheet.current = sheet;
  }, [sheet, load]);

  const choose = (b: Bucket) => {
    setBucket(b);
    try {
      localStorage.setItem(BUCKET_KEY, b);
    } catch {
      /* Private window. */
    }
  };
  const onBucketKey = (e: React.KeyboardEvent) => {
    const i = BUCKETS.findIndex((c) => c.value === bucket);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = BUCKETS[(i + step + BUCKETS.length) % BUCKETS.length].value;
    choose(to);
    tabRefs.current[to]?.focus();
  };

  const markWatched = async (id: string, key: string, label: string) => {
    setBusy(true);
    try {
      setUnwindView(await feedApi<UnwindView>('unwind/watched', { id, key, done: true }));
      notify(`Marked ${label} watched.`, async () => {
        setUnwindView(await feedApi<UnwindView>('unwind/watched', { id, key, done: false }));
      });
    } catch (e) {
      report(e, 'That could not be marked watched.');
    } finally {
      setBusy(false);
    }
  };
  // Tonight's set comes from the clips For you: play it from there, even while the clips row
  // shows Voted or Skipped (the controls go back to For you first), and even when the clip is
  // past the first page (a few more pages load first). Then the Theater opens on it.
  const [waitFor, setWaitFor] = useState<{ id: string; stale?: unknown; tries: number }>();
  const { loadMore: moreClips } = feed;
  const playClip = (clipId: string) => {
    const i = feed.items.findIndex((c) => c.id === clipId);
    if (i >= 0) return setTheater(i);
    if (show !== 'queue' || source !== 'all') {
      setShow('queue');
      setSource('all');
      return setWaitFor({ id: clipId, stale: feed.view, tries: 0 });
    }
    if (!feed.hasMore) return setTheater(0);
    setWaitFor({ id: clipId, tries: 1 });
    void moreClips();
  };
  useEffect(() => {
    if (!waitFor || feed.loading || feed.loadingMore) return;
    if (waitFor.stale !== undefined && feed.view === waitFor.stale) return;
    const i = feed.items.findIndex((c) => c.id === waitFor.id);
    if (i < 0 && feed.hasMore && waitFor.tries < 3) {
      setWaitFor({ id: waitFor.id, tries: waitFor.tries + 1 });
      void moreClips();
      return;
    }
    setWaitFor(undefined);
    setTheaterState(Math.max(0, i));
    setFeedUrl('unwind', { theater: true });
  }, [waitFor, feed.loading, feed.loadingMore, feed.view, feed.items, feed.hasMore, moreClips, setFeedUrl]);
  // A link with &theater=1 (the old "Play the set") opens the Theater once the clips are here.
  const wantTheater = useRef(start.theater);
  useEffect(() => {
    if (!wantTheater.current || feed.loading) return;
    wantTheater.current = false;
    if (feed.items.length) setTheaterState(0);
    else setFeedUrl('unwind', { theater: false });
  }, [feed.loading, feed.items.length, setFeedUrl]);
  const clips = feed.view ? (show === 'queue' ? feed.items.filter(live) : feed.items) : [];
  const clipsFiltered = show !== 'queue' || source !== 'all';
  const votedAny = (feed.view?.summary.counts.up || 0) + (feed.view?.summary.counts.down || 0) > 0;
  const showClips = clips.length > 0 || clipsFiltered || votedAny;

  const rows = useMemo(() => {
    if (!view) return [];
    const seen = new Set(
      [...view.continuing, ...view.deck, ...view.films, ...view.finished].map((s) => s.id),
    );
    const show = (s: ShowCard, fact: string) => ({
      id: s.id,
      title: s.title,
      poster: posterOf(s.id) || s.poster,
      fact,
    });
    const queued = (data?.library || [])
      .filter((t) => t.download && !t.watched && !seen.has(t.id))
      .map((t) => ({
        id: t.id,
        title: t.title,
        poster: posterOf(t.id) || t.poster,
        fact: t.reason || titleFacts(t),
      }));
    queued.forEach((t) => seen.add(t.id));
    const interested = (id: string) => (data?.feedback[id] === 'interested' ? 0 : 1);
    const picks = (data?.picks || [])
      .filter((t) => !seen.has(t.id))
      .map((t, i) => ({ t, i }))
      .sort((a, b) => interested(a.t.id) - interested(b.t.id) || a.i - b.i)
      .map(({ t }) => ({
        id: t.id,
        title: t.title,
        poster: posterOf(t.id) || t.poster,
        fact: t.reason || '',
      }));
    const deckLine = (s: ShowCard) =>
      firstClause(s.why) || [s.network, s.year?.slice(0, 4)].filter(Boolean).join(' · ');
    // What he is in the middle of shows as "Also watching" under the pick, not as a row.
    return [
      { label: 'On deck', items: view.deck.map((s) => show(s, deckLine(s))) },
      { label: 'Films for a long night', items: view.films.map((s) => show(s, deckLine(s))) },
      {
        label: 'Just finished',
        items: view.finished.map((s) => show(s, s.ranked ? 'In your ranking' : 'Not ranked yet')),
      },
      { label: 'You queued these yourself', items: queued },
      { label: 'From your IMDb picks', items: picks },
    ].filter((r) => r.items.length > 0);
  }, [view, data, posterOf]);

  if (!view)
    return failed ? (
      <p className="ln uw-line">
        <span>Unwind could not be loaded.</span>
        <button type="button" className="tx" onClick={() => void load()}>
          Try again
        </button>
      </p>
    ) : (
      <p className="ln">Picking something…</p>
    );

  const pick = view.tonight[bucket];
  const also = view.continuing;
  const channels = view.counts.channelsToApprove;
  const unmatched = lib ? lib.unmatched.filter((f) => f.status !== 'failed').length : 0;
  const broken = lib ? lib.failed.length : 0;
  const preparing = lib?.preparing || 0;
  const posterRow = (r: (typeof rows)[number]) => {
    const all = opened.has(r.label);
    return (
      <section key={r.label} className="s16" aria-label={r.label}>
        <div className="pt-head">
          <h3 className="lb">{r.label}</h3>
          {r.items.length > POSTERS && (
            <ShowAll n={r.items.length} open={all} onToggle={() => toggleRow(r.label)} />
          )}
        </div>
        <div className="pgrid">
          {(all ? r.items : r.items.slice(0, POSTERS)).map((t) => (
            <UnwindPoster
              key={t.id}
              title={t.title}
              poster={t.poster}
              fact={t.fact}
              onOpen={() => openTitle(t.id)}
            />
          ))}
        </div>
      </section>
    );
  };
  const clipsOpen = opened.has(CLIPS_ROW);

  return (
    <>
      <div className="s24">
        <div className="uw-time">
          <span className="ln" id="uw-time-label">
            Tonight I have
          </span>
          <div
            role="tablist"
            aria-labelledby="uw-time-label"
            className="tbs"
            onKeyDown={onBucketKey}
          >
            {BUCKETS.map((c) => (
              <button
                key={c.value}
                ref={(el) => {
                  tabRefs.current[c.value] = el;
                }}
                type="button"
                role="tab"
                id={`uw-time-${c.value}`}
                aria-controls="uw-tonight"
                aria-selected={bucket === c.value}
                tabIndex={bucket === c.value ? 0 : -1}
                className="tb"
                onClick={() => choose(c.value)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div role="tabpanel" id="uw-tonight" aria-labelledby={`uw-time-${bucket}`}>
          <UnwindPick
            pick={pick}
            also={also}
            busy={busy}
            onWatched={(id, key, label) => void markWatched(id, key, label)}
            onPlayClips={playClip}
            onOpenTaste={() => openSheet('taste')}
          />
        </div>
      </div>

      {(channels > 0 || unmatched > 0 || broken > 0 || preparing > 0) && (
        <div className="s24">
          {channels > 0 && (
            <section className="s8" aria-label="Channels to approve">
              <h3 className="act">Channels to approve</h3>
              <p className="act-say">
                OpenClaw found {plural(channels, 'channel')} posting full episodes.
              </p>
              <div className="acts">
                <button type="button" className="sec" onClick={() => openSheet('taste', 'channels')}>
                  Review
                </button>
              </div>
            </section>
          )}
          {(unmatched > 0 || broken > 0) && (
            <section className="s8" aria-label="Library files">
              <h3 className="act">Library files</h3>
              <p className="act-say">
                {[
                  unmatched > 0 &&
                    `${plural(unmatched, 'file')} in the library folder ${unmatched === 1 ? 'is' : 'are'} not matched.`,
                  broken > 0 && `${plural(broken, 'file')} could not be prepared.`,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
              <div className="acts">
                <button type="button" className="sec" onClick={() => openSheet('files')}>
                  {unmatched > 0 ? 'Match them' : 'Show files'}
                </button>
              </div>
            </section>
          )}
          {preparing > 0 && (
            <p className="ln">
              {plural(preparing, 'file')} in the library folder {preparing === 1 ? 'is' : 'are'}{' '}
              being prepared.
            </p>
          )}
        </div>
      )}

      {(rows.length > 0 || showClips) && (
        <div className="s40">
          {showClips && (
            <UnwindClips
              clips={clips}
              show={show}
              source={source}
              onShow={setShow}
              onSource={setSource}
              limit={clipsOpen ? undefined : CLIPS}
              more={
                clips.length > CLIPS && (
                  <ShowAll
                    n={clips.length}
                    open={clipsOpen}
                    onToggle={() => toggleRow(CLIPS_ROW)}
                  />
                )
              }
              loading={feed.loading}
              onPlay={playClip}
            />
          )}
          {rows.map(posterRow)}
        </div>
      )}

      {theater !== null && (
        <Theater
          open
          onClose={() => setTheater(null)}
          lens="taste"
          feed={feed}
          index={theater}
          onIndex={setTheaterState}
          markSeen={show === 'queue'}
        />
      )}
    </>
  );
}
