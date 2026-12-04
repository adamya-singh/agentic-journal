'use client';

// The Learn page: a grid of learning cards, each something he is learning that OpenClaw has turned into a map of
// topics and questions to practise, and at the top a box to ask for another. A card opens into the workspace the
// practice dailies get (LearnWorkspace), at /learn?open=<id>. A card being built is polled every few seconds.
import React from 'react';
import { Instrument_Serif } from 'next/font/google';
import type { LearnCardSummary } from '@/lib/learn/types';
import { ago } from '@/components/practice/parts';
import { LEARN_CSS } from './learn-css';
import { LearnWorkspace, WORKSPACE_CSS } from './LearnWorkspace';
import { Asks } from './Asks';
import { deadlineWords, readinessPercent, readinessWords, solvedWords } from './words';

const serif = Instrument_Serif({ weight: '400', style: ['normal', 'italic'], subsets: ['latin'], variable: '--font-instrument-serif' });

type List = { cards: LearnCardSummary[]; building: boolean };
type Envelope = { success?: boolean; data?: List & { id?: string }; id?: string; error?: unknown };

const BUILDING_EVERY = 4000;
const RESTING_EVERY = 60_000;
const isBuilding = (card: LearnCardSummary) => card.status === 'requested' || card.status === 'building';
const errorOf = (json: Envelope | null, status: number) => (json && typeof json.error === 'string' && json.error !== '' ? json.error : `The Journal answered ${status}.`);

async function post(url: string, body: Record<string, unknown>): Promise<{ json: Envelope | null; error: string | null }> {
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await response.json().catch(() => null)) as Envelope | null;
    return json?.success ? { json, error: null } : { json, error: errorOf(json, response.status) };
  } catch {
    return { json: null, error: 'Could not reach the Journal.' };
  }
}

/** Until OpenClaw names it, a card's name is its request's first words: then the request alone heads the card. */
const namedFromPrompt = (card: LearnCardSummary) => card.prompt.startsWith(card.name.replace(/…$/, '').trim());

const openedNow = () => new URLSearchParams(window.location.search).get('open');

export function LearnPage() {
  const [list, setList] = React.useState<List | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [first, setFirst] = React.useState<string | null>(null);   // the card just asked for: first in the grid
  const [open, setOpen] = React.useState<string | null>(() => openedNow());
  const lastRead = React.useRef(0);

  const load = React.useCallback(async () => {
    lastRead.current = Date.now();
    try {
      const response = await fetch('/api/learn', { cache: 'no-store' });
      const json = (await response.json().catch(() => null)) as Envelope | null;
      if (json?.success && json.data) { setList({ cards: json.data.cards, building: json.data.building }); setError(null); }
      else setError(errorOf(json, response.status));
    } catch {
      setError('Could not reach the Journal.');
    }
  }, []);

  // While a card is being built its notes are read every few seconds; otherwise now and then, and when he comes back.
  const anyBuilding = list?.cards.some(isBuilding) ?? false;
  React.useEffect(() => {
    void load();
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - lastRead.current > 1500) void load(); };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
  }, [load]);
  React.useEffect(() => {
    const every = anyBuilding ? BUILDING_EVERY : RESTING_EVERY;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - lastRead.current >= every - 500) void load(); }, every);
    return () => window.clearInterval(timer);
  }, [anyBuilding, load]);

  // The open card is in the address (/learn?open=<id>): back closes it, a link opens it.
  React.useEffect(() => {
    const moved = () => setOpen(openedNow());
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);
  const openCard = React.useCallback((id: string) => {
    window.history.pushState({ learn: id }, '', `/learn?open=${encodeURIComponent(id)}`);
    setOpen(id);
  }, []);
  const closeCard = React.useCallback(() => {
    if ((window.history.state as { learn?: string } | null)?.learn) window.history.back();
    else { window.history.replaceState(null, '', '/learn'); setOpen(null); }
  }, []);

  const cards = React.useMemo(() => {
    const all = list?.cards ?? [];
    const lead = first ? all.find((card) => card.id === first) : undefined;
    return lead ? [lead, ...all.filter((card) => card !== lead)] : all;
  }, [list, first]);
  const opened = open ? cards.find((card) => card.id === open && card.status === 'ready') ?? null : null;

  const asked = React.useCallback((data: List & { id?: string }, id: string | undefined) => {
    setList({ cards: data.cards, building: data.building });
    if (id) setFirst(id);
  }, []);

  return (
    <div className={`ln ${serif.variable}`}>
      <style dangerouslySetInnerHTML={{ __html: LEARN_CSS + WORKSPACE_CSS }} />
      <div className="ln-in">
        <Ask empty={list !== null && cards.length === 0} building={list?.building ?? true} onAsked={asked} />
        {error && <p className="ln-err" role="alert">{list ? `Could not refresh: ${error}` : error}{!list && <> <button type="button" className="ln-link" onClick={() => void load()}>Try again</button></>}</p>}
        {!list && !error && <p className="ln-dim" role="status">Opening…</p>}
        {cards.length > 0 && (
          <ul className="ln-grid" aria-label="Your learning cards">
            {cards.map((card) => <Card key={card.id} card={card} reachable={list?.building ?? true} onOpen={() => openCard(card.id)} onChanged={() => void load()} />)}
          </ul>
        )}
      </div>
      {opened && <LearnWorkspace key={opened.id} summary={opened} onClose={closeCard} onOpen={openCard} onChanged={() => void load()} />}
    </div>
  );
}

function Ask({ empty, building, onAsked }: { empty: boolean; building: boolean; onAsked: (data: List & { id?: string }, id: string | undefined) => void }) {
  const [prompt, setPrompt] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const field = React.useId();
  const hint = React.useId();
  const send = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const text = prompt.trim();
    if (text === '' || busy) return;
    setBusy(true);
    setError('');
    const { json, error: problem } = await post('/api/learn', { prompt: text });
    setBusy(false);
    if (problem || !json?.data) { setError(problem ?? 'That did not go through. Try again.'); return; }
    setPrompt('');
    onAsked(json.data, json.id ?? json.data.id);
  };
  return (
    <form className="ln-ask" onSubmit={(event) => void send(event)}>
      {empty && <p className="ln-about">Each card here is something you are learning: OpenClaw reads your material and makes a map of its topics and questions to practise, and the Journal gives you the one that pays most each time.</p>}
      <label className="ln-q" htmlFor={field}>What do you want to learn?</label>
      <textarea
        id={field} rows={3} value={prompt} aria-describedby={hint} disabled={busy}
        placeholder="My deep learning final on Dec 15. The practice exam and lecture slides are in Documents/DL."
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send(); }}
      />
      <p className="ln-hint" id={hint}>It helps to say what it is for, by when, and where the material is, if there is any. OpenClaw asks on the card when it needs to know more.</p>
      <div className="ln-row">
        <button type="submit" className="ln-go" disabled={busy || prompt.trim() === ''}>{busy ? 'Asking…' : 'Ask OpenClaw'}</button>
        {!building && <p className="ln-warn">OpenClaw cannot be reached from the Journal right now. Your request will be kept and will wait until it can.</p>}
      </div>
      {error !== '' && <p className="ln-err" role="alert">{error}</p>}
    </form>
  );
}

function Card({ card, reachable, onOpen, onChanged }: { card: LearnCardSummary; reachable: boolean; onOpen: () => void; onChanged: () => void }) {
  const [archiving, setArchiving] = React.useState<'' | 'ask' | 'busy'>('');
  const [error, setError] = React.useState('');
  const act = async (action: 'archive' | 'continue') => {
    setError('');
    if (action === 'archive') setArchiving('busy');
    const { error: problem } = await post(`/api/learn/${encodeURIComponent(card.id)}`, { action });
    if (problem) { setError(problem); setArchiving(''); return; }
    onChanged();
  };
  const ready = card.status === 'ready';
  const due = deadlineWords(card.deadline, card.daysLeft);
  return (
    <li className={`ln-card ${ready ? 'ready' : card.stale ? 'stale' : card.status}`}>
      <div className="ln-top">
        {card.needsYou && <span className="ln-due needs">needs you</span>}
        {due && <span className={`ln-due ${due.tone}`}>{due.text}</span>}
        {ready && card.streak > 1 && <span className="ln-streak">{card.streak} days in a row</span>}
        {archiving === '' && <button type="button" className="ln-x" onClick={() => setArchiving('ask')} aria-label={`Archive ${card.name}`}>Archive</button>}
      </div>
      {ready
        ? <h2 className="ln-name"><button type="button" className="ln-open" onClick={onOpen}>{card.name}</button></h2>
        : !namedFromPrompt(card) && <h2 className="ln-name">{card.name}</h2>}
      {ready ? <ReadyBody card={card} /> : <BuildBody card={card} reachable={reachable} onContinue={() => void act('continue')} />}
      <Asks cardId={card.id} asks={card.asks ?? []} onAnswered={onChanged} />
      {archiving !== '' && (
        <div className="ln-confirm" role="group" aria-label="Archive this card">
          <p>Archive it? It leaves this page; its files and your scores are kept.</p>
          <div className="ln-row">
            <button type="button" className="ln-b" disabled={archiving === 'busy'} onClick={() => void act('archive')}>{archiving === 'busy' ? 'Archiving…' : 'Archive'}</button>
            <button type="button" className="ln-link" onClick={() => setArchiving('')}>Keep it</button>
          </div>
        </div>
      )}
      {error !== '' && <p className="ln-err" role="alert">{error}</p>}
    </li>
  );
}

function ReadyBody({ card }: { card: LearnCardSummary }) {
  const ready = readinessPercent(card.readiness);
  return (
    <>
      {card.goal !== '' && <p className="ln-goal">{card.goal}</p>}
      <div className="ln-ready">
        <span className="ln-k">Readiness</span>
        <span className="ln-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ready} aria-label="Readiness"><i style={{ width: `${ready}%` }} /></span>
        <b>{card.readiness === null ? '–' : `${ready}%`}</b>
        <small>{readinessWords(card.readiness)}</small>
      </div>
      <p className="ln-solved">{solvedWords(card.alone, card.items, card.today)}</p>
      {card.next && (
        <p className="ln-next"><span className="ln-k">Next</span><span><b>{card.next.title}</b><small>{[card.next.topic, card.next.kind].filter(Boolean).join(' · ')}</small></span></p>
      )}
      {card.weakest.length > 0 && (
        <div className="ln-weak">
          <span className="ln-k">Weakest</span>
          <ul>
            {card.weakest.slice(0, 3).map((topic) => (
              <li key={topic.name}>
                <span className="nm">{topic.name}</span>
                <span className="ln-bar" role="img" aria-label={`${topic.score.toFixed(1)} of a target ${topic.target.toFixed(1)}`}>
                  <i style={{ width: `${Math.max(0, Math.min(10, topic.score)) * 10}%` }} />
                  <span className="tg" style={{ left: `${Math.max(0, Math.min(10, topic.target)) * 10}%` }} />
                </span>
                <span className="sc"><b>{topic.score.toFixed(1)}</b> / {topic.target.toFixed(1).replace(/\.0$/, '')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function BuildBody({ card, reachable, onContinue }: { card: LearnCardSummary; reachable: boolean; onContinue: () => void }) {
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setBusy(false); }, [card.status, card.stale, card.progress.length]);
  const notes = card.progress.slice(-3);
  const latest = notes[notes.length - 1];
  const again = () => { setBusy(true); onContinue(); };
  return (
    <>
      <blockquote className={`ln-asked${namedFromPrompt(card) ? ' lead' : ''}`}>{card.prompt}</blockquote>
      {card.status === 'failed' ? (
        <div className="ln-state bad">
          <p className="ln-st"><b>The build stopped.</b></p>
          {card.error && <p className="ln-why">{card.error}</p>}
          <button type="button" className="ln-b" disabled={busy} onClick={again}>{busy ? 'Starting…' : 'Try again'}</button>
        </div>
      ) : card.needsYou ? (
        <div className="ln-state quiet" role="status">
          <p className="ln-st"><b>Waiting for you.</b> OpenClaw asked something it cannot go on without; your answer below continues the build.</p>
        </div>
      ) : card.stale ? (
        <div className="ln-state quiet">
          <p className="ln-st"><b>The build went quiet.</b>{latest && <> Nothing heard since {ago(latest.at)}.</>}</p>
          <button type="button" className="ln-b" disabled={busy} onClick={again}>{busy ? 'Starting…' : 'Continue building'}</button>
        </div>
      ) : (
        <div className="ln-state live" role="status">
          <p className="ln-st"><i aria-hidden="true" />
            {card.status === 'requested' && !reachable ? 'Waiting for OpenClaw, which the Journal cannot reach right now.' : card.status === 'requested' ? 'Asked. OpenClaw is starting on it.' : 'OpenClaw is building this.'}
            {latest && <small> Latest {ago(latest.at)}.</small>}
          </p>
        </div>
      )}
      {notes.length > 0 && (
        <ol className="ln-notes" aria-label="What OpenClaw has said">
          {notes.map((note, i) => <li key={`${note.at}|${i}`}>{note.note}</li>)}
        </ol>
      )}
      {notes.length === 0 && card.status !== 'failed' && <p className="ln-dim">Building a card takes 10 to 45 minutes.</p>}
    </>
  );
}
