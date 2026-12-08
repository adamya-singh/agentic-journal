'use client';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UnwindView } from '@/lib/media/unwind-view';
import { useMediaHub } from './context';
import { FindAddInbox } from './FindAddInbox';
import {
  SEARCH_MIN,
  enterDoes,
  feedLink,
  libraryMatches,
  linkTrack,
  titleFact,
} from './FindAddRules';
import { titlePicture } from './posters';
import { FindAddSearch, type SearchHit } from './FindAddSearch';
import { useQuickAdd } from './useQuickAdd';

const PANEL_ID = 'md-find-panel';
const showsIn = (v: UnwindView) =>
  new Set([...v.continuing, ...v.deck, ...v.films, ...v.finished].map((s) => s.id));

/** The return-key mark: on the field, and on the row Return would do. */
function ReturnMark() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 10l-5 5 5 5" />
      <path d="M20 4v7a4 4 0 0 1-4 4H4" />
    </svg>
  );
}

/**
 * The one field beside the switch: finds a title he has (and filters the Library), adds a
 * YouTube, X or IMDb link to the feed, searches shows and films for Unwind, or hands what he
 * remembers to OpenClaw. Its panel opens under it only when there is something to show.
 */
export function FindAdd() {
  const { query, setQuery, tab, data, api, notify, report, reload, openTitle, touch, posterOf } =
    useMediaHub();
  // A confirmed quick add reloads the library and tells the tabs to look again.
  const onLibraryChanged = useCallback(() => {
    void reload();
    touch();
  }, [reload, touch]);
  const onAdded = useCallback(
    (title: string) => notify(`Added ${title} to your library.`),
    [notify],
  );
  const qa = useQuickAdd({ api, onLibraryChanged, onAdded, onError: report });
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<{ for: string; list: SearchHit[] }>();
  const [inUnwind, setInUnwind] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string>();
  const [pos, setPos] = useState<{ top: number; right: number; maxHeight: number }>();
  const wrap = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const text = query.trim();
  const link = feedLink(text);
  const enter = enterDoes(text, tab);
  const matches = link ? [] : libraryMatches(data?.library || [], text);
  const found = hits && hits.for === text ? hits.list : undefined;
  const show = open && (!!text || qa.active);

  // The panel is fixed under the field, so the Mission panel's rounded clip never cuts it off.
  useLayoutEffect(() => {
    if (!show) return;
    const place = () => {
      const r = form.current?.getBoundingClientRect();
      if (!r) return;
      const top = r.bottom + 8;
      setPos({
        top,
        right: Math.max(16, window.innerWidth - r.right),
        maxHeight: Math.max(160, window.innerHeight - top - 16),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, { capture: true });
    };
  }, [show]);

  // Outside press closes the panel.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const addLink = async (url: string) => {
    setLinking(true);
    try {
      const r = await api<{ added: boolean }>('/feed/add', { url, track: linkTrack(tab) });
      notify(r.added ? 'Added to your feed' : 'Already in your feed');
      setQuery('');
      touch();
    } catch (e) {
      report(e, 'The link could not be added.');
    } finally {
      setLinking(false);
    }
  };
  const search = async () => {
    if (text.length < SEARCH_MIN || searching) return;
    setSearching(true);
    try {
      const [list, view] = await Promise.all([
        api<SearchHit[]>(`/unwind/search?q=${encodeURIComponent(text)}`),
        api<UnwindView>('/unwind').catch(() => undefined),
      ]);
      if (view) setInUnwind(showsIn(view));
      setHits({ for: text, list });
    } catch (e) {
      report(e, 'The search did not work.');
    } finally {
      setSearching(false);
    }
  };
  const addToUnwind = async (h: SearchHit) => {
    setAdding(h.id);
    try {
      setInUnwind(showsIn(await api<UnwindView>('/unwind/add', { id: h.id })));
      notify(`Added ${h.title} to Unwind.`);
      touch();
    } catch (e) {
      report(e, 'It could not be added to Unwind.');
    } finally {
      setAdding(undefined);
    }
  };
  const fromMemory = async () => {
    if (await qa.submit(text)) setQuery('');
  };
  const onEnter = () => {
    if (enter === 'link' && link) void addLink(link);
    else if (enter === 'search') void search();
    else if (enter === 'memory') void fromMemory();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && show) {
      e.preventDefault();
      setOpen(false);
      input.current?.focus();
    } else if (
      e.key === 'ArrowDown' &&
      show &&
      e.target === input.current &&
      !query.includes('\n')
    ) {
      const first = wrap.current?.querySelector<HTMLElement>(
        `#${PANEL_ID} button:not(:disabled), #${PANEL_ID} input, #${PANEL_ID} a`,
      );
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  // Focus moving out of the field and its panel closes the panel (a press elsewhere is above).
  const onBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && !wrap.current?.contains(next)) setOpen(false);
  };

  return (
    <div ref={wrap} className="fa" onKeyDown={onKeyDown} onBlur={onBlur}>
      <form
        ref={form}
        className="add"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(true);
          onEnter();
        }}
      >
        <label htmlFor="md-find-add" className="vh">
          Find a title you have, or add one: something you watched, or something to keep on disk
        </label>
        {/* A textarea, so several titles can go in at once: Shift+Return for a new line, or paste
            several lines. Return alone does what the panel marks. */}
        <textarea
          id="md-find-add"
          ref={input}
          rows={Math.min(4, Math.max(1, query.split('\n').length))}
          wrap="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              form.current?.requestSubmit();
            }
          }}
          onFocus={() => setOpen(true)}
          placeholder="Find or add a title"
          autoComplete="off"
          enterKeyHint="go"
          maxLength={2000}
          aria-controls={show ? PANEL_ID : undefined}
          aria-describedby={qa.needsYou ? 'md-find-waits' : undefined}
        />
        {qa.needsYou && (
          <>
            <span className="dot now" aria-hidden="true" />
            <span id="md-find-waits" className="vh">
              Something you added is waiting for you
            </span>
          </>
        )}
        <ReturnMark />
      </form>
      {show && (
        <div
          id={PANEL_ID}
          className="fa-pan"
          role="region"
          aria-label="Find or add"
          style={pos}
        >
          {matches.length > 0 && (
            <section className="s8">
              <h2 className="lb">In your library</h2>
              <div className="rows">
                {matches.map((t) => {
                  const pic = posterOf(t.id) || titlePicture(t);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="fa-row"
                      onClick={() => {
                        setOpen(false);
                        openTitle(t.id);
                      }}
                    >
                      <span className={t.source === 'youtube' ? 'fa-pic wide' : 'fa-pic'}>
                        {pic ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            className={t.source === 'youtube' ? 'th' : 'po'}
                            src={pic}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className={t.source === 'youtube' ? 'th' : 'po'} />
                        )}
                      </span>
                      <span className="rw">
                        <span className="ti t1">{t.title}</span>
                        <span className="sub t1">{titleFact(t)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {text && (
            <section className="s8">
              <h2 className="lb">Add</h2>
              <div className="rows">
                {link ? (
                  <button
                    type="button"
                    className="fa-row"
                    disabled={linking}
                    onClick={() => void addLink(link)}
                  >
                    <span className="rw">
                      <span className="ti">
                        {linking ? 'Adding the link…' : 'Add this link to your feed'}
                      </span>
                      <span className="sub t1">
                        {tab === 'unwind' ? 'It joins Unwind' : 'It joins Pretrain'}
                      </span>
                    </span>
                    <ReturnMark />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="fa-row"
                      disabled={searching || text.length < SEARCH_MIN || text.includes('\n')}
                      onClick={() => void search()}
                    >
                      <span className="rw">
                        <span className="ti">Search shows and films</span>
                        <span className="sub t1">
                          {searching
                            ? 'Searching IMDb and TVmaze…'
                            : 'Add one to Unwind. It is checked against IMDb and TVmaze first.'}
                        </span>
                      </span>
                      {enter === 'search' && <ReturnMark />}
                    </button>
                    {found && (
                      <FindAddSearch
                        hits={found}
                        inUnwind={inUnwind}
                        adding={adding}
                        onAdd={(h) => void addToUnwind(h)}
                      />
                    )}
                    <button
                      type="button"
                      className="fa-row"
                      disabled={qa.busy}
                      onClick={() => void fromMemory()}
                    >
                      <span className="rw">
                        <span className="ti t1">
                          {text.includes('\n')
                            ? `Add these ${text.split('\n').filter((l) => l.trim()).length} lines from memory`
                            : `Add “${text}” from memory`}
                        </span>
                        <span className="sub t1">OpenClaw reads it and checks IMDb</span>
                      </span>
                      {enter === 'memory' && <ReturnMark />}
                    </button>
                  </>
                )}
              </div>
            </section>
          )}
          <FindAddInbox qa={qa} />
        </div>
      )}
    </div>
  );
}
