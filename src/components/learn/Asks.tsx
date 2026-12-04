'use client';

// The questions OpenClaw has asked him about a card, each with a way to answer: its options as buttons when it gave
// some, and always a line of his own. A blocking one says the build waits for it. Shown on the card in the grid and
// at the head of the card's workspace; answering posts {action: 'answer'} and the page reads the card again.
import React from 'react';
import type { LearnAskView } from '@/lib/learn/types';
import { askWords } from './words';

export function Asks({ cardId, asks, onAnswered }: { cardId: string; asks: LearnAskView[]; onAnswered: () => void }) {
  if (asks.length === 0) return null;
  return (
    <ul className="ln-qs" aria-label="Questions for you">
      {asks.map((ask) => <Ask key={ask.id} cardId={cardId} ask={ask} onAnswered={onAnswered} />)}
    </ul>
  );
}

function Ask({ cardId, ask, onAnswered }: { cardId: string; ask: LearnAskView; onAnswered: () => void }) {
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const field = React.useId();
  const send = async (answer: string) => {
    const clean = answer.trim();
    if (clean === '' || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/learn/${encodeURIComponent(cardId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'answer', ask: ask.id, answer: clean }),
      });
      const json = (await response.json().catch(() => null)) as { success?: boolean; error?: unknown } | null;
      if (!json?.success) { setError(typeof json?.error === 'string' && json.error !== '' ? json.error : `The Journal answered ${response.status}.`); setBusy(false); return; }
      setText('');
      onAnswered();
    } catch {
      setError('Could not reach the Journal.');
      setBusy(false);
    }
  };
  const words = askWords(ask);
  return (
    <li className={`ln-qa${ask.blocking ? ' blocking' : ''}`}>
      <span className="ln-k">{words.head}</span>
      <p className="ln-qa-q">{ask.text}</p>
      <p className="ln-qa-why">{ask.why}</p>
      {words.assume && <p className="ln-qa-why">{words.assume}</p>}
      {ask.options && ask.options.length > 0 && (
        <div className="ln-row ln-qa-opts">
          {ask.options.map((option) => <button key={option} type="button" className="ln-b" disabled={busy} onClick={() => void send(option)}>{option}</button>)}
        </div>
      )}
      <form className="ln-qa-own" onSubmit={(event) => { event.preventDefault(); void send(text); }}>
        <label className="ln-sr" htmlFor={field}>Your answer</label>
        <input
          id={field} value={text} disabled={busy} maxLength={1000}
          placeholder={ask.options?.length ? 'Or in your own words' : 'Your answer'}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="ln-b" disabled={busy || text.trim() === ''}>{busy ? 'Sending…' : 'Answer'}</button>
      </form>
      {error !== '' && <p className="ln-err" role="alert">{error}</p>}
    </li>
  );
}
