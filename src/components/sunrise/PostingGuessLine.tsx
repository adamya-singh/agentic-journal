'use client';

import React from 'react';
import { confirmPostingRequest, guessWords, type PostingGuessView } from '@/lib/posting-guess';

// The line above a task's work while the posting its email is for is a guess: what it could also be for, and the
// button that has OpenClaw find out. It goes once the posting is confirmed or the email is moved.

export const POSTING_GUESS_CSS = `
.srw-guess{flex:none;display:flex;align-items:center;gap:8px 14px;margin:8px 0 0;padding:9px 12px 9px 14px;border-radius:12px;border:1px solid rgba(60,30,10,.14);background:rgba(255,255,255,.62);color:#3a2415;font:400 13px/1.45 var(--sans)}
.srw-guess p{flex:1;min-width:0;margin:0;overflow-wrap:anywhere}
.srw-guess p b{font-weight:600}
.srw-guess .srp-btn{flex:none}
.cols-1 .srw-guess{flex-direction:column;align-items:stretch}
.cols-1 .srw-guess .srp-btn{justify-content:center}
`;

/** How often the brief is read again while OpenClaw looks, so the line goes when it has settled it. */
const LOOK_EVERY_MS = 8000;

export function PostingGuessLine({ guess, send, reload }: {
  guess: PostingGuessView;
  /** Sends the question to OpenClaw in a new chat of this workspace and opens it; what went wrong, or null. */
  send: (text: string) => Promise<string | null>;
  reload: () => void;
}) {
  const [phase, setPhase] = React.useState<'idle' | 'sending' | 'asked'>('idle');
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (phase !== 'asked') return;
    const timer = window.setInterval(reload, LOOK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [phase, reload]);
  const ask = async () => {
    setPhase('sending');
    setProblem(null);
    const refused = await send(confirmPostingRequest(guess));
    setProblem(refused);
    setPhase(refused ? 'idle' : 'asked');
  };
  return (
    <div className="srw-guess" role="group" aria-label="Which posting this is for">
      <p><b>The posting is a guess.</b> {guessWords(guess)}{problem && <span role="alert"> {problem}</span>}</p>
      <button type="button" className="srp-btn quiet" disabled={phase !== 'idle'} onClick={() => void ask()}>
        {phase === 'sending' ? 'Asking…' : phase === 'asked' ? 'OpenClaw is looking' : 'Have OpenClaw confirm which posting'}
      </button>
    </div>
  );
}
