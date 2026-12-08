'use client';
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ShowCard, UnwindView } from '@/lib/media/unwind-view';
import { useMediaHub } from './context';
import { OnDiskBlock, useKeep } from './TitleOnDisk';
import { titleActions, titleWhere } from './TitleRules';
import { TitleYours } from './TitleYours';
import { loadUnwind as loadUnwindStore, useUnwind } from './UnwindData';

const showIn = (v: UnwindView | undefined, id: string): ShowCard | undefined =>
  v && [...v.continuing, ...v.deck, ...v.films, ...v.finished].find((s) => s.id === id);

function PlayIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <path d="M7 4.5v15l13-7.5z" />
    </svg>
  );
}
function OutIcon() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

/** The side panel's body for one title: the one home of every action on that title. */
export function TitlePanel({ id }: { id: string }) {
  const hub = useMediaHub();
  const { data, titleOf, requestOf, rankOf, pendingTier, pendingJobs, posterOf } = hub;
  const { act, api, busy, notify, reload, report, error } = hub;
  // The Unwind tab's own copy of the view, so a change made here shows there at once.
  const { view: unwind, failed: unwindFailed } = useUnwind();
  const [unwindTried, setUnwindTried] = useState(false);
  const unwindLoaded = !!unwind || unwindFailed || unwindTried;
  const [working, setWorking] = useState(false);

  const loadUnwind = useCallback(async () => {
    try {
      await loadUnwindStore();
    } catch {
      // Without Unwind the panel still shows the library's actions.
    } finally {
      setUnwindTried(true);
    }
  }, []);
  useEffect(() => {
    void loadUnwind();
  }, [loadUnwind]);

  const where = titleWhere(data, id);
  const title = titleOf(id);
  const show = showIn(unwind, id);
  const request = requestOf(id);
  const a = titleActions({
    id,
    title,
    where,
    show,
    request,
    rank: rankOf.get(id),
    pendingTier: pendingTier.get(id),
    saving: pendingJobs.some((j) => j.titleId === id),
    interested: data?.feedback[id] === 'interested',
  });
  const keep = useKeep(id);

  // An action with Undo: POST, toast with Undo, then reload the hub and Unwind.
  const run = async (path: string, body: object, text: string, undoBody?: object) => {
    setWorking(true);
    try {
      await api(path, body);
      notify(
        text,
        undoBody
          ? async () => {
              await api(path, undoBody);
              await loadUnwind();
            }
          : undefined,
      );
      await Promise.all([reload(), loadUnwind()]);
    } catch (e) {
      report(e, 'Action failed.');
    } finally {
      setWorking(false);
    }
  };
  if (!title && !show && !request) {
    if (!data || !unwindLoaded) return <p className="ln">Loading…</p>;
    return (
      <>
        <h2 className="hs">Not found</h2>
        <p className="ln">This title is no longer in your library, your picks or Unwind.</p>
      </>
    );
  }

  const youtube = title?.source === 'youtube';
  const poster = posterOf(id) || title?.poster || show?.poster;
  const off = busy || working;
  const showDisk = a.onDisk || !!keep.options;
  const reasons = [
    show?.why && { k: 'Taste', v: show.why },
    title?.reason && where !== 'library' && { k: 'IMDb', v: title.reason },
    show?.kind === 'series' &&
      show.watched > 0 && { k: 'You', v: `${show.watched} of ${show.total} episodes watched.` },
  ].filter((r): r is { k: string; v: string } => !!r);

  return (
    <>
      <div className="tp-head">
        <div className={youtube ? 'tp-pic wide' : 'tp-pic'}>
          {poster ? (
            // Remote posters and thumbnails are already sized; keep the source as given.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={youtube ? 'th' : 'po'}
              src={poster}
              alt=""
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className={youtube ? 'th' : 'po'} />
          )}
        </div>
        <div className="s8" style={{ flex: 1 }}>
          <h2 className="hs">{a.name}</h2>
          {a.facts && <p className="note">{a.facts}</p>}
        </div>
      </div>
      {a.badges.length > 0 && <p className="ln">{a.badges.join(' · ')}</p>}
      {reasons.length > 0 && (
        <dl className="tp-why">
          {reasons.map((r) => (
            <React.Fragment key={r.k}>
              <dt className="lb">{r.k}</dt>
              <dd>{r.v}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {error && (
        <p className="oops" role="alert">
          {error}
        </p>
      )}

      <div className="s16">
        {a.play ? (
          <div className="s8">
            <Link className="pri full" href={a.play.href}>
              <PlayIcon />
              {a.play.label}
            </Link>
            {a.play.line && <p className="ln">{a.play.line}</p>}
          </div>
        ) : (
          a.keep && (
            <div className="s8">
              <button
                type="button"
                className="pri full"
                disabled={keep.busy || !!keep.options}
                onClick={() => void keep.prepare(true)}
              >
                Keep on disk
              </button>
              <p className="ln">Original audio, English subtitles</p>
              {!showDisk && keep.error && (
                <p className="oops" role="alert">
                  {keep.error}
                </p>
              )}
            </div>
          )
        )}
        <div className="acts">
          {a.findWay && (
            <Link className="tx" href={a.findWay}>
              Find a way to play it
            </Link>
          )}
          {a.markWatched && show && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void run(
                  '/unwind/watched',
                  { id: show.id, key: a.markWatched!.key, done: true },
                  `Marked ${a.markWatched!.label} watched.`,
                  { id: show.id, key: a.markWatched!.key, done: false },
                )
              }
            >
              Mark watched
            </button>
          )}
          {a.pause && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void run(
                  '/unwind/state',
                  { id, state: 'paused' },
                  'Paused. Pick it back up from here any time.',
                  { id, state: 'watching' },
                )
              }
            >
              Pause show
            </button>
          )}
          {a.unpause && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void run('/unwind/state', { id, state: 'watching' }, 'Back to watching.')
              }
            >
              Pick it back up
            </button>
          )}
          {a.notForMe && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void run('/unwind/state', { id, state: 'dropped' }, 'Taken out of Unwind.', {
                  id,
                  state: 'deck',
                })
              }
            >
              Not for me
            </button>
          )}
          {a.interest && (
            <button
              type="button"
              className="tx"
              disabled={off}
              aria-pressed={a.badges.includes('Interested')}
              onClick={() =>
                void act(
                  '/feedback',
                  { id, value: data?.feedback[id] === 'interested' ? null : 'interested' },
                  'Preference saved.',
                )
              }
            >
              {data?.feedback[id] === 'interested' ? 'No longer interested' : 'More like this'}
            </button>
          )}
          {a.notInterested && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void run(
                  '/feedback',
                  { id, value: 'dismissed' },
                  'Hidden from recommendations. Restore it under How it is tuned.',
                  { id, value: null },
                )
              }
            >
              Not interested
            </button>
          )}
          {a.restore && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() => void act('/feedback', { id, value: null }, 'Recommendation restored.')}
            >
              Restore
            </button>
          )}
          {a.remove && (
            <button
              type="button"
              className="tx"
              disabled={off}
              onClick={() =>
                void act(
                  '/youtube/unkeep',
                  { id },
                  'Removed from your library. It stays skipped in your YouTube history.',
                )
              }
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {showDisk && <OnDiskBlock request={request} kept={a.kept} retry={a.retry} seasonal={a.seasons} keep={keep} />}
      <TitleYours id={id} a={a} onUnwind={() => void loadUnwind()} />
      {a.link && (
        <a
          className="tx"
          href={a.link.href}
          target="_blank"
          rel="noreferrer"
          style={{ alignSelf: 'flex-start' }}
        >
          {a.link.label}
          <OutIcon />
        </a>
      )}
    </>
  );
}
