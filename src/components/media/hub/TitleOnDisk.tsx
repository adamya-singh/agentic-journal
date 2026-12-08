'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { feedApi } from '@/components/media/feed/api';
import { ACQUISITION_LABELS } from '@/lib/media/acquisition-types';
import { useMediaHub } from './context';
import type { Acquisition } from './types';

interface KeepOptions {
  title: string;
  kind: string;
  seasons: number[];
  selected: number[];
}

/**
 * Keep on disk, lifted from KeepOnDisk in MediaDownloads.tsx: `prepare` asks the server which
 * seasons exist (a film is requested straight away), `save` requests the chosen seasons,
 * `stop` stops monitoring (files stay), `retry` searches again.
 */
export function useKeep(id: string) {
  const { notify, reload } = useMediaHub();
  const [options, setOptions] = useState<KeepOptions>();
  const [seasons, setSeasons] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(
    async (fn: () => Promise<string | undefined>) => {
      setBusy(true);
      setError('');
      try {
        const text = await fn();
        if (text) {
          notify(text);
          await reload();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'That did not work.');
      } finally {
        setBusy(false);
      }
    },
    [notify, reload],
  );
  const save = useCallback(
    (chosen?: number[]) =>
      run(async () => {
        await feedApi('acquisition/request', { id, seasons: chosen });
        // The boxes close; the seasons now kept show as text with "Change seasons".
        setOptions(undefined);
        return chosen
          ? 'Seasons saved. New episodes in them are added automatically.'
          : 'Kept on disk. The download starts in the background.';
      }),
    [id, run],
  );
  const prepare = useCallback(
    (requestFilm: boolean) =>
      run(async () => {
        const o = await feedApi<KeepOptions>('acquisition/prepare', { id });
        if (o.kind === 'film') {
          if (!requestFilm) return undefined;
          await feedApi('acquisition/request', { id });
          return 'Kept on disk. The download starts in the background.';
        }
        setOptions(o);
        setSeasons(o.selected);
        return undefined;
      }),
    [id, run],
  );
  const stop = useCallback(
    () =>
      run(async () => {
        await feedApi('acquisition/cancel', { id });
        setOptions(undefined);
        return 'No longer kept on disk. Files already downloaded stay.';
      }),
    [id, run],
  );
  const retry = useCallback(
    () =>
      run(async () => {
        await feedApi('acquisition/retry', { id });
        return 'Searching again.';
      }),
    [id, run],
  );
  // Opening a title never writes: `prepare` runs only when he presses Keep on disk or
  // Change seasons.
  useEffect(() => {
    setOptions(undefined);
    setError('');
  }, [id]);
  const toggle = (n: number, on: boolean) =>
    setSeasons((s) => (on ? [...s, n].sort((a, b) => a - b) : s.filter((v) => v !== n)));
  const close = () => setOptions(undefined);
  return { options, seasons, toggle, busy, error, prepare, save, stop, retry, close };
}
export type Keep = ReturnType<typeof useKeep>;

const pct = (p?: number) => (p === undefined ? undefined : Math.round(p * 100));

/** Its state in words, as the old download list said it. */
export function requestWords(r: Acquisition) {
  const p = pct(r.progress);
  const what =
    r.kind === 'series'
      ? r.seasons.length
        ? `Seasons ${r.seasons.map((s) => (s === 0 ? 'specials' : s)).join(', ')}`
        : 'Choose seasons to begin'
      : 'Film';
  const n = r.items.length;
  return [
    `${ACQUISITION_LABELS[r.status]}${p !== undefined ? ` · ${p}%` : ''}`,
    what,
    `${n.toLocaleString()} playable ${n === 1 ? 'item' : 'items'}`,
  ].join(' · ');
}

/**
 * The "On disk" block: state, the problem note, seasons, Retry search, Stop keeping. A kept
 * series shows its seasons as text; "Change seasons" asks the server for the boxes.
 */
export function OnDiskBlock({
  request,
  kept,
  retry,
  seasonal,
  keep,
}: {
  request?: Acquisition;
  kept: boolean;
  retry: boolean;
  /** A kept series whose seasons can be changed. */
  seasonal: boolean;
  keep: Keep;
}) {
  const { options, seasons, toggle, busy, error } = keep;
  const p = pct(request?.progress);
  const unchanged =
    !!options &&
    seasons.length === options.selected.length &&
    seasons.every((s) => options.selected.includes(s));
  return (
    <section className="s8" aria-labelledby="tp-disk">
      <h3 id="tp-disk" className="lb">
        On disk
      </h3>
      <div className="s16">
        {request ? (
          <div className="s8">
            <p className="note">{requestWords(request)}</p>
            {request.status === 'downloading' && p !== undefined && (
              <span className="trk dl" aria-hidden="true">
                <span style={{ width: `${p}%` }} />
              </span>
            )}
          </div>
        ) : (
          kept && <p className="note">Waiting for the download manager to pick it up.</p>
        )}
        {request?.status === 'attention' ? (
          <div className="s4">
            <p className="act">Needs attention</p>
            <p className="note">
              {request.note ||
                'The manager reported a download or import problem. Check its queue before retrying.'}
            </p>
          </div>
        ) : (
          request?.note && <p className="note">{request.note}</p>
        )}
        {options && (
          <fieldset className="tp-seas">
            <legend className="vh">Seasons to keep</legend>
            {!kept && (
              <p className="ln">
                Choose seasons. New episodes in these seasons will be added automatically. Future
                seasons are a separate choice.
              </p>
            )}
            {options.seasons.map((n) => (
              <label key={n}>
                <input
                  type="checkbox"
                  checked={seasons.includes(n)}
                  onChange={(e) => toggle(n, e.target.checked)}
                />
                {n === 0 ? 'Specials' : `Season ${n}`}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p className="oops" role="alert">
            {error}
          </p>
        )}
        <div className="acts">
          {retry && (
            <button type="button" className="sec" disabled={busy} onClick={() => void keep.retry()}>
              Retry search
            </button>
          )}
          {options && (
            <button
              type="button"
              className={kept ? 'tx' : 'sec'}
              disabled={busy || !seasons.length || (kept && unchanged)}
              onClick={() => void keep.save(seasons)}
            >
              {kept ? 'Save seasons' : 'Keep these seasons'}
            </button>
          )}
          {kept && seasonal && !options && (
            <button
              type="button"
              className="tx"
              disabled={busy}
              onClick={() => void keep.prepare(false)}
            >
              Change seasons
            </button>
          )}
          {options && (
            <button type="button" className="tx" disabled={busy} onClick={keep.close}>
              Cancel
            </button>
          )}
          {kept && (
            <button
              type="button"
              className="tx"
              disabled={busy}
              title="Stop monitoring. Files already on disk stay."
              onClick={() => void keep.stop()}
            >
              Stop keeping
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
