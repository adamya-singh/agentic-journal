'use client';
import React, { useId, useState } from 'react';
import { useMediaHub } from './context';
import { typeWords } from './posters';
import {
  STATUSES,
  STATUS_LABEL,
  settingsWords,
  usePendingChoice,
  type InboxAct,
  type Pending,
} from './useQuickAdd';

/**
 * A match waiting for him (QuickAdd's PendingCard): the best candidate in one line with
 * "Add to library", "Change" (the candidates, where he is with it, Favorite, Keep on disk),
 * "None of these" (a hint, then "Ask again") and "Skip".
 */
export function FindAddMatch({
  p,
  busy,
  act,
  primary,
}: {
  p: Pending;
  busy: boolean;
  act: InboxAct;
  /** The panel's one filled button goes on the first match only. */
  primary: boolean;
}) {
  const { pick, picked, settings, choose, set, inLibrary, toImdb } = usePendingChoice(p);
  const [changing, setChanging] = useState(false);
  const [hinting, setHinting] = useState(false);
  const [hint, setHint] = useState('');
  const id = useId();
  const confirm = () => void act('/inbox/confirm', { id: p.id, pick, settings });
  const skip = () => void act('/inbox/dismiss', { id: p.id });
  const { posterOf } = useMediaHub();
  const facts = [picked.year, typeWords(picked.label)].filter(Boolean).join(' · ');
  const pickedPic = posterOf(picked.id) || picked.poster;

  return (
    <div className="fa-it s12">
      <div className="s4">
        <p className="ln t1" title={p.text}>
          “{p.phrase}”
        </p>
        {p.note && <p className="ln">OpenClaw: {p.note}</p>}
        {p.fallback && (
          <p className="note">
            OpenClaw could not be reached, so these are IMDb’s matches for your words.{' '}
            <button
              type="button"
              className="tx"
              disabled={busy}
              onClick={() => void act('/inbox/retry', { id: p.entryId })}
            >
              Ask OpenClaw again
            </button>
          </p>
        )}
      </div>
      <div className="fa-hit">
        <span className="dot now" aria-hidden="true" />
        <span className="fa-pic">
          {pickedPic ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="po" src={pickedPic} alt="" referrerPolicy="no-referrer" />
          ) : (
            <span className="po" />
          )}
        </span>
        <span className="rw">
          <a
            className="ti t1"
            href={`https://www.imdb.com/title/${picked.id}/`}
            target="_blank"
            rel="noreferrer"
          >
            {picked.title}
          </a>
          <span className="sub t1">
            {[facts, changing ? picked.cast : settingsWords(settings)].filter(Boolean).join(' · ')}
          </span>
        </span>
      </div>

      {changing && (
        <div className="s16">
          <fieldset className="fa-fs">
            <legend className="vh">Which one you meant</legend>
            {p.candidates.map((c) => (
              <label key={c.id} className="fa-cand">
                <input
                  type="radio"
                  name={`${id}-pick`}
                  checked={c.id === pick}
                  onChange={() => choose(c.id)}
                />
                <span className="fa-pic c40">
                  {posterOf(c.id) || c.poster ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className="po"
                      src={posterOf(c.id) || c.poster}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="po" />
                  )}
                </span>
                <span className="t1" style={{ minWidth: 0 }}>
                  <span className="ti">{c.title}</span>{' '}
                  <span className="sub">
                    {[c.year, typeWords(c.label), p.known[c.id] ? 'In library' : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div role="radiogroup" aria-label="Where you are with it" className="acts">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={settings.status === s}
                className="sec fa-st"
                onClick={() => set({ status: s })}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          <div className="acts">
            <label className="fa-ck">
              <input
                type="checkbox"
                checked={settings.favorite}
                onChange={() => set({ favorite: !settings.favorite })}
              />
              Favorite
            </label>
            <label className="fa-ck">
              <input
                type="checkbox"
                checked={settings.download}
                onChange={() => set({ download: !settings.download })}
              />
              Keep on disk
            </label>
          </div>
        </div>
      )}

      {hinting ? (
        <form
          className="s12"
          onSubmit={async (e) => {
            e.preventDefault();
            if (hint.trim() && (await act('/inbox/clarify', { id: p.id, hint }))) setHinting(false);
          }}
        >
          <p className="note">Tell OpenClaw more and it will look again.</p>
          <div className="fa-hint">
            <label htmlFor={`${id}-hint`} className="vh">
              Which one you meant
            </label>
            <input
              id={`${id}-hint`}
              autoFocus
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              maxLength={500}
              placeholder="Which one, then? e.g. the 2008 one with Christian Bale"
            />
          </div>
          <div className="acts">
            <button type="submit" className="sec" disabled={busy || !hint.trim()}>
              Ask again
            </button>
            <button type="button" className="tx" onClick={() => setHinting(false)}>
              Cancel
            </button>
            <button type="button" className="tx" disabled={busy} onClick={skip}>
              Skip
            </button>
          </div>
        </form>
      ) : (
        <div className="acts">
          <button
            type="button"
            className={primary ? 'pri' : 'sec'}
            disabled={busy}
            onClick={confirm}
          >
            {inLibrary ? 'Update' : 'Add to library'}
          </button>
          {changing ? (
            <button type="button" className="tx" disabled={busy} onClick={() => setHinting(true)}>
              None of these
            </button>
          ) : (
            <button type="button" className="tx" onClick={() => setChanging(true)}>
              Change
            </button>
          )}
          <button
            type="button"
            className="tx"
            disabled={busy}
            aria-label={`Skip “${p.phrase}”`}
            onClick={skip}
          >
            Skip
          </button>
          {toImdb && <span className="ln">Also saves to IMDb</span>}
        </div>
      )}
    </div>
  );
}
