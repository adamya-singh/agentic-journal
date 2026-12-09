'use client';
import React, { useId, useState } from 'react';
import { CloseIcon } from './CloseIcon';
import { FindAddMatch } from './FindAddMatch';
import type { InboxAct, QuickAdd, Unmatched } from './useQuickAdd';

/**
 * Every state of the quick add, in the field's panel: what OpenClaw is reading, what could not
 * be read, matches to confirm, readings that matched nothing, and what was added lately.
 */
export function FindAddInbox({ qa }: { qa: QuickAdd }) {
  const { inbox, busy, act, waiting } = qa;
  if (!inbox) return null;
  const recent = inbox.recent.filter((r) => r.state === 'added');
  const any = inbox.reading.length + inbox.failed.length + waiting > 0;
  if (!any && !recent.length) return null;
  return (
    <div className="s16">
      {inbox.reading.length > 0 && (
        <div className="rows" role="status">
          {inbox.reading.map((r) => (
            <div key={r.id} className="fa-row">
              <span className="dot fa-pulse" aria-hidden="true" />
              <span className="note t1" style={{ flex: 1 }} title={r.text}>
                {r.status === 'reading' ? 'OpenClaw is working out' : 'Waiting for OpenClaw'} “
                {r.text}”
              </span>
              {r.status === 'queued' && (
                <button
                  type="button"
                  className="tx"
                  aria-label={`Cancel “${r.text}”`}
                  disabled={busy}
                  onClick={() => void act('/inbox/dismiss-entry', { id: r.id })}
                >
                  <CloseIcon />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {inbox.failed.map((f) => (
        <div key={f.id} className="fa-it s8">
          <p className="act">Not added</p>
          <p className="act-say">OpenClaw could not work out “{f.text}”.</p>
          {f.error && <p className="ln">{f.error}</p>}
          <div className="acts">
            <button
              type="button"
              className="sec"
              disabled={busy}
              onClick={() => void act('/inbox/retry', { id: f.id })}
            >
              Try again
            </button>
            <button
              type="button"
              className="tx"
              disabled={busy}
              onClick={() => void act('/inbox/dismiss-entry', { id: f.id })}
            >
              Dismiss
            </button>
          </div>
        </div>
      ))}
      {waiting > 0 && (
        <p className="lb">
          Waiting for you · {waiting.toLocaleString('en-US')} to confirm
        </p>
      )}
      {inbox.pending.map((p, i) => (
        <FindAddMatch key={p.id} p={p} busy={busy} act={act} primary={i === 0} />
      ))}
      {inbox.unmatched.map((u) => (
        <NothingMatched key={u.id} u={u} busy={busy} act={act} />
      ))}
      {!waiting && recent.length > 0 && (
        <p className="ln t1">Recently added: {recent.map((r) => r.title).join(' · ')}</p>
      )}
    </div>
  );
}

/** A reading that matched nothing on IMDb: a hint, then "Ask again", or "Skip". */
function NothingMatched({ u, busy, act }: { u: Unmatched; busy: boolean; act: InboxAct }) {
  const [hint, setHint] = useState('');
  const id = useId();
  return (
    <form
      className="fa-it s12"
      onSubmit={(e) => {
        e.preventDefault();
        if (hint.trim()) void act('/inbox/clarify', { id: u.id, hint });
      }}
    >
      <div className="s8">
        <p className="act">Nothing on IMDb matched</p>
        <p className="act-say">“{u.phrase}”</p>
        {u.note && <p className="ln">OpenClaw: {u.note}</p>}
        <p className="note">Tell OpenClaw more and it will look again.</p>
      </div>
      <div className="fa-hint">
        <label htmlFor={`${id}-hint`} className="vh">
          A hint for “{u.phrase}”
        </label>
        <input
          id={`${id}-hint`}
          value={hint}
          onChange={(e) => setHint(e.target.value)}
          maxLength={500}
          placeholder="The year, an actor, what it is about"
        />
      </div>
      <div className="acts">
        <button type="submit" className="sec" disabled={busy || !hint.trim()}>
          Ask again
        </button>
        <button
          type="button"
          className="tx"
          disabled={busy}
          onClick={() => void act('/inbox/dismiss', { id: u.id })}
        >
          Skip
        </button>
      </div>
    </form>
  );
}
