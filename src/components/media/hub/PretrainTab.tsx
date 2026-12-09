'use client';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  feedApi,
  type FeedCard,
  type FeedFilter,
  type FeedSource,
} from '@/components/media/feed/api';
import { useFeed } from '@/components/media/feed/useFeed';
import type { CompassKind } from '@/lib/media/feed-types';
import type { EpisodeView, TbpnView } from '@/lib/media/tbpn';
import { CloseIcon } from './CloseIcon';
import { useMediaHub } from './context';
import { GridPicture, reasonLine } from './PretrainBits';
import { PretrainPick } from './PretrainPick';
import { publishPretrain, savedLens, savePrefs, usePretrainShared } from './PretrainStore';
import { Theater } from './Theater';
import { useFeedActions } from './TheaterActions';
import { compassSentence } from './TunedRules';
import { usableLens } from './url';

type Source = FeedSource | 'all';
const PAGE = 6;
const FALLBACK =
  'Only what moves you toward who you want to be. Vote things up or down and the feed learns.';

const live = (i: FeedCard) => i.state !== 'down' && i.state !== 'skipped';
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The line under the header while Pretrain is selected. */
export function PretrainLine() {
  const { openTuned } = useMediaHub();
  const { lens, compass } = usePretrainShared();
  const text =
    compass && (lens === 'short' || lens === 'long')
      ? compassSentence(lens, compass, FALLBACK)
      : '';
  return (
    <p className="ln pt-line">
      {text && <span>{text}</span>}
      <button type="button" className="tx" onClick={openTuned}>
        How it is tuned
      </button>
    </p>
  );
}

/** The Pretrain tab body: the pick, then "After that", as sibling groups. */
export function PretrainTab() {
  const hub = useMediaHub();
  const { version, setFeedUrl } = hub;
  const ids = useId();
  // The page's address and the hub keep these, so a link (or coming back to the tab) opens them.
  const start = hub.feedUrl.pretrain;
  // A linked compass, else his last choice, else short-term (falls back to long when not usable).
  const [lens, setLens] = useState<CompassKind>(() => savedLens(start.compass));
  const [filter, setFilterState] = useState<FeedFilter>(start.show);
  const [source, setSourceState] = useState<Source>(start.source);
  const [count, setCount] = useState(PAGE);
  const [theater, setTheaterState] = useState({ open: false, index: 0 });
  const [tbpn, setTbpn] = useState<EpisodeView>();
  const setFilter = (v: FeedFilter) => {
    setFilterState(v);
    setFeedUrl('pretrain', { show: v });
  };
  const setSource = (v: Source) => {
    setSourceState(v);
    setFeedUrl('pretrain', { source: v });
  };
  const setTheater = (next: { open: boolean; index: number }) => {
    setTheaterState(next);
    setFeedUrl('pretrain', { theater: next.open });
  };

  const feed = useFeed({ compass: lens, filter, source: source === 'all' ? undefined : source });
  const { items, view, loading, loadingMore, hasMore, loadMore, error, setError } = feed;
  const { vote, skip, watchlist } = useFeedActions(feed, lens);

  useEffect(() => {
    const usable = usableLens(lens, view?.compasses.short.usable);
    if (view && usable !== lens) setLens(usable);
  }, [view, lens]);
  // Something added in the field (a link) shows without leaving the tab.
  const { reload } = feed;
  const seenVersion = useRef(version);
  useEffect(() => {
    if (seenVersion.current === version) return;
    seenVersion.current = version;
    void reload();
  }, [version, reload]);
  // A link with &theater=1 opens the Theater at the first item once the feed is here.
  const wantTheater = useRef(start.theater);
  useEffect(() => {
    if (!wantTheater.current || loading) return;
    wantTheater.current = false;
    if (items.length) setTheaterState({ open: true, index: 0 });
    else setFeedUrl('pretrain', { theater: false });
  }, [loading, items.length, setFeedUrl]);
  useEffect(() => {
    publishPretrain({ lens, compass: view?.compasses[lens] });
  }, [lens, view]);
  useEffect(() => setCount(PAGE), [lens, filter, source]);

  // Today's Diet TBPN, when there is an episode from today still to watch.
  useEffect(() => {
    void feedApi<TbpnView>('tbpn')
      .then((v) => {
        const today = localDay(new Date());
        setTbpn(
          v.queue.find((e) => e.state !== 'watched' && localDay(new Date(e.publishedAt)) === today),
        );
      })
      .catch(() => {});
  }, []);

  const forYou = filter === 'queue';
  const pick = forYou ? items.find(live) : undefined;
  const rest = useMemo(
    () => (forYou ? items.filter((i) => live(i) && i !== pick) : items),
    [forYou, items, pick],
  );
  const shown = rest.slice(0, count);
  const cells = shown.map((item) => (
    <GridItem key={item.id} item={item} filter={filter} onPress={() => play(item)} />
  ));
  // The day's TBPN sits third, as in the mockup.
  if (tbpn && forYou && (source === 'all' || source === 'youtube'))
    cells.splice(Math.min(2, cells.length), 0, <TbpnItem key="tbpn" episode={tbpn} />);

  // Shown without a vote counts as seen, as the top card of the old stream did.
  const { markSeen } = feed;
  const pickId = pick?.id;
  useEffect(() => {
    if (!pickId) return;
    const t = setTimeout(() => markSeen(pickId), 1500);
    return () => clearTimeout(t);
  }, [pickId, markSeen]);

  const play = (item?: FeedCard) =>
    setTheater({ open: true, index: Math.max(0, item ? items.indexOf(item) : 0) });
  const showMore = () => {
    const next = count + PAGE;
    setCount(next);
    if (hasMore && rest.length < next + PAGE) void loadMore();
  };

  // T opens the Theater at the pick, as it switched to Theater on the old feed page.
  const blocked = !!hub.panel || !!hub.sheet || hub.ranker.open || theater.open;
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 't' || !items.length)
        return;
      setTheaterState({ open: true, index: Math.max(0, pick ? items.indexOf(pick) : 0) });
      setFeedUrl('pretrain', { theater: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocked, items, pick, setFeedUrl]);

  const shortUsable = !!view?.compasses.short.usable;
  const shortWhy = view?.compasses.short.available
    ? 'OpenClaw hasn’t judged the feed against it yet'
    : 'No short-term compass yet';
  const label = forYou ? 'After that' : filter === 'voted' ? 'Voted' : 'Skipped';
  const counted = (view?.summary.counts.up ?? 0) + (view?.summary.counts.down ?? 0);

  let quiet = '';
  if (loading && !items.length) quiet = 'Loading your feed…';
  else if (!items.length)
    quiet =
      filter === 'queue'
        ? `${counted > 0 ? 'You’re all caught up.' : 'Your feed is being filled.'} OpenClaw looks for more every morning. Paste a link in the field to put something in yourself.`
        : `${filter === 'voted' ? 'Nothing voted yet.' : 'Nothing skipped.'} Votes and skips from the feed show up here.`;

  return (
    <>
      {error && (
        <p className="oops" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="tx"
            aria-label="Dismiss error"
            onClick={() => setError('')}
          >
            <CloseIcon />
          </button>
        </p>
      )}
      {pick && (
        <PretrainPick
          item={pick}
          onPlay={() => play(pick)}
          onVote={(v) => void vote(pick, v)}
          onSkip={() => void skip(pick)}
          onWatchlist={() => void watchlist(pick)}
        />
      )}
      <section aria-labelledby={`${ids}-after`} className="s16">
        <div className="pt-head">
          <h2 id={`${ids}-after`} className="lb">
            {label}
          </h2>
          <div className="pt-qs">
            <label className="vh" htmlFor={`${ids}-show`}>
              Show
            </label>
            <select
              id={`${ids}-show`}
              className="qs"
              value={filter}
              onChange={(e) => setFilter(e.target.value as FeedFilter)}
            >
              <option value="queue">For you</option>
              <option value="voted">Voted</option>
              <option value="skipped">Skipped</option>
            </select>
            <label className="vh" htmlFor={`${ids}-source`}>
              Source
            </label>
            <select
              id={`${ids}-source`}
              className="qs"
              value={source}
              onChange={(e) => setSource(e.target.value as Source)}
            >
              <option value="all">Everything</option>
              <option value="youtube">YouTube</option>
              <option value="x">Posts</option>
              <option value="imdb">Films</option>
            </select>
            <label className="vh" htmlFor={`${ids}-compass`}>
              Compass
            </label>
            <select
              id={`${ids}-compass`}
              className="qs"
              value={lens}
              title={view && !shortUsable ? shortWhy : undefined}
              onChange={(e) => {
                const v = e.target.value as CompassKind;
                setLens(v);
                savePrefs({ lens: v });
                setFeedUrl('pretrain', { compass: v });
              }}
            >
              <option value="short" disabled={!!view && !shortUsable}>
                {view && !shortUsable ? `Short-term (${shortWhy})` : 'Short-term'}
              </option>
              <option value="long">Long-term</option>
            </select>
          </div>
        </div>
        {quiet ? (
          <p className="ln">{quiet}</p>
        ) : (
          <>
            {cells.length > 0 && <div className="tgrid">{cells}</div>}
            {rest.length > count || hasMore ? (
              <button
                type="button"
                className="tx pt-more"
                onClick={showMore}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading…' : 'Show more'}
              </button>
            ) : (
              <p className="ln">{forYou ? 'That’s everything for now.' : 'That’s all of them.'}</p>
            )}
          </>
        )}
      </section>
      <Theater
        open={theater.open}
        onClose={() => setTheater({ ...theater, open: false })}
        lens={lens}
        feed={feed}
        index={theater.index}
        onIndex={(index) => setTheaterState((t) => ({ ...t, index }))}
        markSeen={forYou}
      />
    </>
  );
}

function GridItem({
  item,
  filter,
  onPress,
}: {
  item: FeedCard;
  filter: FeedFilter;
  onPress: () => void;
}) {
  const state =
    filter === 'voted'
      ? item.state === 'up'
        ? 'Voted up'
        : item.state === 'down'
          ? 'Voted down'
          : ''
      : '';
  const why = [state, reasonLine(item)].filter(Boolean).join(' · ');
  return (
    <button type="button" className="it" onClick={onPress}>
      <GridPicture item={item} />
      <span className="pt-two">
        <span className="ti t1">{item.title}</span>
        {why && <span className="sub t1">{why}</span>}
      </span>
    </button>
  );
}

function TbpnItem({ episode }: { episode: EpisodeView }) {
  return (
    <Link href="/media/tbpn" className="it">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="th"
        src={episode.thumbnail}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
      />
      <span className="pt-two">
        <span className="ti t1">Diet TBPN</span>
        <span className="sub t1">{episode.title}</span>
      </span>
    </Link>
  );
}
