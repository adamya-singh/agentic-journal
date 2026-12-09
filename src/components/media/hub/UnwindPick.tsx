'use client';
import React from 'react';
import Link from 'next/link';
import { clock } from '@/components/media/feed/api';
import { minutesLabel } from '@/components/media/unwind/ui';
import type { Pick, ShowCard } from '@/lib/media/unwind-view';
import { useMediaHub } from './context';
import { watchHref } from './UnwindData';

const PlayIcon = () => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
    <path d="M7 4.5v15l13-7.5z" />
  </svg>
);

/** "Also watching": the shows he is in the middle of, as links that play the next episode. */
function AlsoWatching({ shows }: { shows: ShowCard[] }) {
  if (!shows.length) return null;
  return (
    <div className="uw-also">
      <span>Also watching</span>
      {shows.map((o) => (
        <Link key={o.id} href={watchHref(o.id, o.next?.key)} className="tx">
          {o.title}
        </Link>
      ))}
    </div>
  );
}

/**
 * Tonight's one pick for the time he has: a show or film, a set of clips, or nothing (with why).
 * The `.pri` here is the screen's only one.
 */
export function UnwindPick({
  pick,
  also,
  busy,
  onWatched,
  onPlayClips,
  onOpenTaste,
}: {
  pick: Pick;
  /** Other shows he is in the middle of, for "Also watching". */
  also: ShowCard[];
  busy: boolean;
  onWatched: (id: string, key: string, label: string) => void;
  onPlayClips: (clipId: string) => void;
  onOpenTaste: () => void;
}) {
  const { posterOf } = useMediaHub();
  if (pick.kind === 'none')
    return (
      <section aria-label="Your next watch" className="s8">
        <p className="note">{pick.note}</p>
        <button
          type="button"
          className="tx"
          style={{ alignSelf: 'flex-start' }}
          onClick={onOpenTaste}
        >
          Open your taste card
        </button>
        <AlsoWatching shows={also} />
      </section>
    );

  if (pick.kind === 'clips') {
    const clips = pick.clips || [];
    const creators = [...new Set(clips.map((c) => c.creator.name).filter(Boolean))].slice(0, 3);
    return (
      <section aria-label="Your next watch" className="uw-pick">
        <div className="uw-four">
          {clips.slice(0, 4).map((c) => {
            const src = c.youtube?.thumbnail || c.x?.media[0]?.preview || '';
            return src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={c.id} className="th" src={src} alt="" referrerPolicy="no-referrer" />
            ) : (
              <div key={c.id} className="th" />
            );
          })}
        </div>
        <div className="uw-body">
          <h2 className="hs">
            {clips.length} clip{clips.length === 1 ? '' : 's'} · about{' '}
            {minutesLabel(pick.minutes) || '1 min'}
          </h2>
          <p className="uw-meta">
            {pick.note}
            {creators.length ? ` ${creators.join(', ')}.` : ''}
          </p>
          <div className="acts">
            <button
              type="button"
              className="pri"
              disabled={!clips.length}
              onClick={() => clips[0] && onPlayClips(clips[0].id)}
            >
              <PlayIcon />
              Play the set
            </button>
          </div>
          <AlsoWatching shows={also} />
        </div>
      </section>
    );
  }

  const s = pick.show!;
  const poster = posterOf(s.id) || s.poster;
  const eps = pick.episodes || [];
  const first = eps[0];
  const series = s.kind === 'series';
  const left = first && first.resumeAt > 0 && eps.length === 1;
  const meta = [
    series && first?.label,
    pick.minutes > 0 && `${minutesLabel(pick.minutes)}${left ? ' left' : ''}`,
    s.network,
    series && s.total > 0 && `episode ${s.watched + 1} of ${s.total}`,
    eps.length > 1 && `${eps.length} episodes`,
  ].filter(Boolean);
  const taste = s.why || pick.note;
  // The show's own reason is the taste card's; the pick's note says why tonight.
  const tasteLabel = s.why ? 'Taste' : 'Why';
  const you =
    first && first.resumeAt > 0
      ? `Resume at ${clock(first.resumeAt)}.`
      : s.why && s.state === 'watching'
        ? pick.note
        : '';
  const label = first
    ? first.playable
      ? first.resumeAt
        ? 'Resume'
        : 'Play here'
      : 'Find a way to play it'
    : 'Open';
  const pct = series && s.total ? Math.round((s.watched / s.total) * 100) : 0;

  return (
    <section aria-label="Your next watch" className="uw-pick">
      <div className="uw-po">
        {poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="po" src={poster} alt="" referrerPolicy="no-referrer" />
        ) : (
          <div className="po" />
        )}
      </div>
      <div className="uw-body">
        <h2 className="hx">{s.title}</h2>
        {meta.length > 0 && <p className="uw-meta">{meta.join(' · ')}</p>}
        {series && s.total > 0 && (
          <span
            className="trk uw-trk"
            role="img"
            aria-label={`${s.watched} of ${s.total} episodes watched`}
          >
            <span style={{ width: `${pct}%` }} />
          </span>
        )}
        {(taste || you) && (
          <dl className="uw-why">
            {taste && (
              <>
                <dt className="lb">{tasteLabel}</dt>
                <dd>{taste}</dd>
              </>
            )}
            {you && (
              <>
                <dt className="lb">You</dt>
                <dd>{you}</dd>
              </>
            )}
          </dl>
        )}
        <div className="acts">
          <Link href={watchHref(s.id, first?.key)} className="pri">
            <PlayIcon />
            {label}
          </Link>
          {first && (
            <button
              type="button"
              className="tx"
              disabled={busy}
              onClick={() =>
                onWatched(s.id, first.key, series ? `${s.title} ${first.label}` : s.title)
              }
            >
              Mark watched
            </button>
          )}
        </div>
        <AlsoWatching shows={also.filter((o) => o.id !== s.id)} />
      </div>
    </section>
  );
}
