'use client';
import React from 'react';
import { useMediaHub } from './context';
import { LibraryPicture, LibraryPoster } from './LibraryPoster';
import {
  attentionNote,
  onDiskGroups,
  percent,
  serviceTrouble,
  storageNotice,
  type DiskEntry,
  type LibraryFilters,
} from './LibraryView';

const SETUP_NOTE =
  'Setup instructions: docs/media-stack.md. Downloads start after network routing and tested sources are connected. Unavailable titles remain on your wanted list.';

/**
 * The On disk view of the Library: everything the old "Downloads & streaming" box showed and did.
 * Things that need him first (setup, a service that is down, storage, stuck downloads), then one
 * group per download state, then what is ready as posters. Silent when all is well.
 */
export function OnDisk({ filters, idle }: { filters: LibraryFilters; idle: boolean }) {
  const hub = useMediaHub();
  const { downloads, downloadsError, data, titleOf, isLiked, openTitle, openSheet } = hub;
  const { act, busy, reload } = hub;
  if (!downloads)
    return downloadsError ? (
      <p className="ln lib-say" role="status">
        What is kept on disk could not be loaded: {downloadsError}{' '}
        <button type="button" className="tx" disabled={busy} onClick={() => void reload()}>
          Try again
        </button>
      </p>
    ) : (
      <p className="ln">Loading what is kept on disk…</p>
    );
  const g = onDiskGroups(downloads.requests, data?.library || [], titleOf, filters, isLiked);
  const trouble = downloads.setup.length ? null : serviceTrouble(downloads.services);
  const retry = (e: DiskEntry) =>
    void act('/acquisition/retry', { id: e.id }, `Searching for ${e.title.title} again.`);
  const queue = () =>
    void act(
      '/acquisition/bulk',
      { ids: g.wantedIds.slice(0, 100) },
      'Queued what you keep on disk. Downloads start in the background.',
    );
  const storage = storageNotice(downloads.storage);
  const nothing = !g.attention.length && !g.states.length && !g.ready.length;

  const row = (e: DiskEntry, action: React.ReactNode) => (
    <div key={e.id} className="row">
      <span className="pic">
        <LibraryPicture title={e.title} />
      </span>
      <button type="button" className="rw" onClick={() => openTitle(e.id)}>
        <span className="ti t1">{e.title.title}</span>
        <span className="sub t1">{e.sub}</span>
      </button>
      {action}
    </div>
  );

  return (
    <>
      {downloads.setup.length > 0 && (
        <section className="s16" aria-labelledby="lib-setup">
          <h3 id="lib-setup" className="act">
            Finish setup
          </h3>
          <ul className="lib-list">
            {downloads.setup.map((note) => (
              <li key={note} className="act-say">
                {note}
              </li>
            ))}
          </ul>
          <p className="ln lib-say">{SETUP_NOTE}</p>
          <div className="acts">
            <button type="button" className="sec" disabled={busy} onClick={() => void reload()}>
              Check again
            </button>
            <button type="button" className="tx" onClick={() => openSheet('services')}>
              Show services
            </button>
          </div>
        </section>
      )}

      {trouble && (
        <section className="s16" aria-labelledby="lib-trouble">
          <h3 id="lib-trouble" className="act">
            {trouble.label}
          </h3>
          {trouble.say && <p className="act-say">{trouble.say}</p>}
          <div className="acts">
            <button type="button" className="tx" disabled={busy} onClick={() => void reload()}>
              Check again
            </button>
            <button type="button" className="tx" onClick={() => openSheet('services')}>
              Show services
            </button>
          </div>
        </section>
      )}

      {storage.problem && (
        <section className="s16" aria-labelledby="lib-storage">
          <h3 id="lib-storage" className="act">
            Storage
          </h3>
          <p className="act-say" role="status">
            {storage.problem}
          </p>
        </section>
      )}

      {g.attention.length > 0 && (
        <section className="s16" aria-labelledby="lib-attention">
          <h3 id="lib-attention" className="act">
            Needs attention · {g.attention.length.toLocaleString('en-US')}
          </h3>
          <p className="ln lib-say">{attentionNote(g.attention)}</p>
          <div className="rows">
            {g.attention.map((e) =>
              row(
                e,
                <button type="button" className="sec" disabled={busy} onClick={() => retry(e)}>
                  Retry search
                </button>,
              ),
            )}
          </div>
        </section>
      )}

      {g.states.map(({ state, label, entries }) => (
        <section key={state} className="s16" aria-labelledby={`lib-${state}`}>
          <h3 id={`lib-${state}`} className="lb">
            {label}
          </h3>
          {/* The storage guard's progress word ("Fetching file information…") is quiet. */}
          {state === 'downloading' && storage.progress && (
            <p className="ln">{storage.progress}</p>
          )}
          <div className="rows">
            {entries.map((e) => {
              const p = e.request && percent(e.request);
              if (state === 'downloading' || (p !== undefined && state !== 'paused'))
                return row(
                  e,
                  <span className="lib-prog">
                    <span className="trk dl" aria-hidden="true">
                      <span style={{ width: `${p ?? 0}%` }} />
                    </span>
                    <span className="note tn">{p === undefined ? '…' : `${p}%`}</span>
                  </span>,
                );
              // The old box offered "Retry search" on every kept request; the server refuses it
              // while a search, download or import is already on its way.
              const canRetry = e.request?.wanted && (state === 'wanted' || state === 'paused');
              return row(
                e,
                canRetry ? (
                  <button type="button" className="tx" disabled={busy} onClick={() => retry(e)}>
                    Retry search
                  </button>
                ) : null,
              );
            })}
          </div>
        </section>
      ))}

      {(g.ready.length > 0 || g.wantedIds.length > 0) && (
        <section className="s16" aria-labelledby="lib-ready">
          <div className="lib-lbrow">
            <h3 id="lib-ready" className="lb">
              Ready
            </h3>
            {g.wantedIds.length > 0 && (
              <button type="button" className="tx" disabled={busy} onClick={queue}>
                Queue selected media
              </button>
            )}
          </div>
          {g.ready.length ? (
            <div className="pgrid">
              {g.ready.map((e) => (
                <LibraryPoster key={e.id} title={e.title} line={e.sub} onOpen={openTitle} />
              ))}
            </div>
          ) : (
            <p className="ln">Nothing is ready to play yet.</p>
          )}
        </section>
      )}

      {nothing &&
        (g.total && !idle ? (
          <p className="ln">No media matches these filters.</p>
        ) : !g.total ? (
          <p className="ln">Nothing is kept on disk yet. Open a title and choose Keep on disk.</p>
        ) : null)}
    </>
  );
}
