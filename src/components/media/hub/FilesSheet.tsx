'use client';
import React, { useEffect, useRef, useState } from 'react';
import { feedApi } from '@/components/media/feed/api';
import type { UnwindView } from '@/lib/media/unwind-view';
import { useMediaHub } from './context';
import {
  loadUnwind,
  loadUnwindLibrary,
  setUnwindView,
  useUnwind,
  type UnwindHit,
  type UnwindLibrary,
} from './UnwindData';

type LibFile = UnwindLibrary['unmatched'][number];

const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

/** The episode a file plays as: a film, the guessed episode, or the first episode. */
function keyFor(hit: UnwindHit, file?: LibFile) {
  const g = file?.guess;
  if (hit.kind === 'film') return 'film';
  return g?.season !== undefined && g.number !== undefined ? `S${g.season}E${g.number}` : 'S1E1';
}

/**
 * The body of the "Files on this computer" sheet: files in the library folder the Journal could
 * not match or prepare, and a search to match one to a show or film. `sheet.arg` may name a file
 * to start matching.
 */
export function FilesSheet() {
  const { sheet, notify, report, posterOf } = useMediaHub();
  const { lib } = useUnwind();
  const [matching, setMatching] = useState<string>();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<UnwindHit[]>();
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadUnwindLibrary().catch((e) => report(e, 'The library folder could not be read.'));
  }, [report]);

  const search = async (text: string) => {
    if (text.trim().length < 2) return;
    setSearching(true);
    try {
      setHits(await feedApi<UnwindHit[]>(`unwind/search?q=${encodeURIComponent(text.trim())}`));
    } catch (e) {
      report(e, 'The search did not work.');
    } finally {
      setSearching(false);
    }
  };
  const start = (f: LibFile) => {
    setMatching(f.id);
    setHits(undefined);
    const guess = f.guess?.title || '';
    setQ(guess);
    if (guess) void search(guess);
    requestAnimationFrame(() => input.current?.focus());
  };
  const stop = () => {
    setMatching(undefined);
    setHits(undefined);
    setQ('');
  };

  // Opened on one file: start matching it once the list is here.
  const argUsed = useRef(false);
  useEffect(() => {
    if (argUsed.current || !lib || !sheet?.arg) return;
    argUsed.current = true;
    const f = lib.unmatched.find((x) => x.id === sheet.arg);
    if (f) start(f);
    // start is stable enough for a one-time call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, sheet?.arg]);

  const match = async (hit: UnwindHit) => {
    if (!matching) return;
    const file = lib?.unmatched.find((f) => f.id === matching);
    setBusy(true);
    try {
      const view = await feedApi<UnwindView>('unwind/match', {
        fileId: matching,
        id: hit.id,
        key: keyFor(hit, file),
      });
      setUnwindView(view);
      notify(`Matched ${file?.rel.split('/').pop() || 'the file'} to ${hit.title}.`);
      stop();
      await loadUnwind().catch(() => loadUnwindLibrary());
    } catch (e) {
      report(e, 'That file could not be matched.');
    } finally {
      setBusy(false);
    }
  };

  const file = lib?.unmatched.find((f) => f.id === matching);
  const empty = lib && !lib.unmatched.length && !lib.failed.length && !lib.preparing;

  return (
    <>
      <div className="s8">
        <h2 className="hs">Files on this computer</h2>
        <p className="ln">
          Files in the library folder. The Journal matches them by name and makes them playable
          here.
        </p>
      </div>

      {!lib ? (
        <p className="ln">Reading the library folder…</p>
      ) : empty ? (
        <p className="ln">
          Every file in the library folder is matched
          {lib.ready ? `; ${plural(lib.ready, 'file')} ready to play` : ''}.
        </p>
      ) : (
        <>
          {lib.preparing > 0 && (
            <p className="ln">
              {plural(lib.preparing, 'file')} {lib.preparing === 1 ? 'is' : 'are'} being prepared.
            </p>
          )}

          {file && (
            <section className="s12" aria-label="Match a file">
              <p className="note">
                Matching <span className="fs-rel">{file.rel}</span>
              </p>
              <form
                className="fs-find"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(q);
                }}
              >
                <label htmlFor="fs-search" className="vh">
                  Search shows and films
                </label>
                <input
                  ref={input}
                  id="fs-search"
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Silicon Valley, 12th Fail…"
                  autoComplete="off"
                />
                <button type="submit" className="tx" disabled={searching || q.trim().length < 2}>
                  {searching ? 'Searching…' : 'Search'}
                </button>
              </form>
              {hits && (
                <div className="rows">
                  {hits.length === 0 && <p className="ln">Nothing found.</p>}
                  {hits.map((h) => (
                    <div key={h.id} className="row">
                      <span className="pic">
                        {posterOf(h.id) || h.poster ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            className="po"
                            src={posterOf(h.id) || h.poster}
                            alt=""
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="po" aria-hidden="true" />
                        )}
                      </span>
                      <span className="rw">
                        <span className="ti t1">{h.title}</span>
                        <span className="sub t1">
                          {[h.kind === 'film' ? 'Film' : 'Series', h.year, h.network]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="sec"
                        disabled={busy}
                        onClick={() => void match(h)}
                      >
                        Match file
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="tx"
                style={{ alignSelf: 'flex-start' }}
                onClick={stop}
              >
                Cancel
              </button>
            </section>
          )}

          {lib.unmatched.length > 0 && (
            <section className="s16" aria-label="Not matched">
              <h3 className="lb">Not matched · {lib.unmatched.length.toLocaleString()}</h3>
              <div className="rows">
                {lib.unmatched.map((f) => (
                  <div key={f.id} className="row">
                    <span className="rw">
                      <span className="t1 fs-rel">{f.rel}</span>
                      {f.guess?.title && (
                        <span className="sub t1">
                          Looks like {f.guess.title}
                          {f.guess.season !== undefined && f.guess.number !== undefined
                            ? ` · S${f.guess.season} E${f.guess.number}`
                            : f.guess.year
                              ? ` · ${f.guess.year}`
                              : ''}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="tx"
                      aria-pressed={matching === f.id}
                      onClick={() => (matching === f.id ? stop() : start(f))}
                    >
                      {matching === f.id ? 'Matching above' : 'Match to a title'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {lib.failed.length > 0 && (
            <section className="s16" aria-label="Could not be prepared">
              <h3 className="lb">Could not be prepared · {lib.failed.length.toLocaleString()}</h3>
              <div className="rows">
                {lib.failed.map((f) => (
                  <div key={f.id} className="row">
                    <span className="dot bad" aria-hidden="true" />
                    <span className="rw">
                      <span className="t1 fs-rel">{f.rel}</span>
                      <span className="sub">
                        {f.error?.slice(0, 120) || 'Could not be prepared.'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
