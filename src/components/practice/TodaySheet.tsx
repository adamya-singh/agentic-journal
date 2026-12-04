'use client';

// Today's problem, as the daily task's first sheet (and a learning card's): what it is and why, the ways in (the
// track's site in his own browser first; on a card the question itself, whole, since its items live in the
// Journal), OpenClaw's introduction read by zooming, a card's worked answer behind a button, and at the foot how it
// went, which moves his scores and (on a daily) checks the daily task off in the same press. Everything that differs
// between the tracks is read from the view, not from the track's id.
import React from 'react';
import { PostBlocks, PostView, type PostActs } from '@/components/experiments/ExperimentPost';
import { countWords, minutesWords, originWords, sourcesWords } from '@/components/learn/words';
import { OUTCOMES, OUTCOME_WORDS, type DayPick, type Difficulty, type Outcome, type PracticeView } from '@/lib/practice/types';
import type { LearnView } from '@/lib/learn/types';
import type { PostBlock } from '@/lib/experiments/types';
import type { PracticeHandle } from './usePractice';
import { clock, dayOf, failure, fmt, learnOf, Moves, Stale, Waiting } from './parts';

export interface TodaySheetProps {
  lc: PracticeHandle;
  doneToday?: boolean;                                   // the daily task is checked off for today
  onDone?: () => Promise<void>;                          // checks the daily task off for today; none (a learning card): nothing to check off
  onOpenHere?: (url: string) => void;                    // opens the problem as a tab inside the workspace's built-in browser
  onAsk?: (text: string) => void;                        // puts a question to OpenClaw in the workspace's chat
}

// Practice posts carry no follow-ups.
const NO_ACTS: PostActs = { follow: () => {}, plan: () => {} };
const DIFFICULTY_WORDS: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const OUTCOME_HINTS: Record<Outcome, string> = { alone: 'No hints, no peeking', hint: 'A hint or a peek got me there', failed: 'Ran out of time or read the answer' };

export function TodaySheet(props: TodaySheetProps): React.ReactElement {
  const { lc } = props;
  if (!lc.view) return <Waiting lc={lc} />;
  if (!lc.view.pick) return <NoPick lc={lc} />;
  return <Today key={`${lc.view.pick.date}|${lc.view.pick.slug}`} {...props} view={lc.view} pick={lc.view.pick} />;
}

function NoPick({ lc }: { lc: PracticeHandle }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const pick = async () => { setBusy(true); setError(await lc.act({ action: 'repick' }) ?? ''); setBusy(false); };
  return (
    <div className="xw lc">
      <Stale lc={lc} />
      <div className="xw-none">
        <b>Nothing is picked for today yet.</b>
        <p>{lc.view && learnOf(lc.view) ? 'The Journal picks where practice pays most, by its rule.' : 'OpenClaw picks one each morning. The Journal can pick one now by its rule.'}</p>
        <div className="xw-acts">
          <button type="button" className="xw-b go lc-b" disabled={busy} onClick={() => void pick()}>{busy ? 'Picking…' : 'Pick one now'}</button>
          <button type="button" className="xw-b lc-b" onClick={lc.reload}>Look again</button>
        </div>
        {error !== '' && <p className="xw-err" role="alert">{error}</p>}
      </div>
    </div>
  );
}

function Today({ lc, view, pick, doneToday = false, onDone, onOpenHere, onAsk }: TodaySheetProps & { view: PracticeView; pick: DayPick }) {
  const topic = view.topics.find((row) => row.id === pick.topic);
  const card = learnOf(view);
  const item = card?.item ?? null;
  const [repicking, setRepicking] = React.useState(false);
  const [repickError, setRepickError] = React.useState('');
  // Once he has tried it (or his account on the site shows it solved) today's problem stays today's problem.
  const settled = view.attempt !== null || view.accepted !== null;
  const repick = async () => { setRepicking(true); setRepickError(await lc.act({ action: 'repick' }) ?? ''); setRepicking(false); };
  const minutes = minutesWords(item?.minutes ?? null);
  const origin = item ? originWords(item.origin) : '';
  const from = item ? sourcesWords(item.sources) : '';

  return (
    <div className="xw lc">
      <Stale lc={lc} />
      <header className="lc-head">
        <div className="lc-kick">
          <span className="xw-lab">Today’s problem</span>
          <span className={`lc-diff ${pick.difficulty}`}>{DIFFICULTY_WORDS[pick.difficulty]}</span>
          {pick.kind && <span className="lc-tool">{pick.kind}</span>}
          {pick.tool && <span className="lc-tool">{pick.tool}</span>}
          {minutes !== '' && <span className="lc-min">{minutes}</span>}
          {origin !== '' && <span className="lc-min">{origin}</span>}
        </div>
        <h2 className="lc-title">{pick.number !== null && <><span className="no">{pick.number}.</span> </>}{pick.title}</h2>
        <p className="lc-topic">Trains <b>{topic?.name ?? pick.topic}</b>{topic && <> · {fmt(topic.score)} / 10</>}</p>
        {from !== '' && <p className="lc-from">From: {from}</p>}
        {pick.why !== '' && <p className="lc-why">{pick.why}</p>}
        {pick.by === 'journal' && !card && <p className="lc-quiet">The Journal picked this by its rule. OpenClaw has not written the introduction yet.</p>}
      </header>

      {/* A card's question is the thing to do: whole, never behind a zoom, as the problem's page is on a site. */}
      {item && item.question.length > 0 && (
        <section className="lc-q" aria-label="The question">
          <span className="xw-lab">The question</span>
          <PostBlocks blocks={item.question} math />
        </section>
      )}

      <div className="lc-ways">
        {pick.url !== '' && (
          <a className="lc-open" href={pick.url} target="_blank" rel="noopener noreferrer">
            Open on {view.track.name} <span className="arrow" aria-hidden="true">↗</span><span className="xw-sr"> (opens in your browser)</span>
          </a>
        )}
        {pick.url !== '' && onOpenHere && <button type="button" className="xw-b lc-b" onClick={() => onOpenHere(pick.url)}>Open here</button>}
        <span className={`lc-more${pick.url === '' ? ' alone' : ''}`}>
          <button type="button" className="xw-link" disabled={settled || repicking} title={settled ? 'Today’s try is already under way' : undefined} onClick={() => void repick()}>
            {repicking ? 'Picking another…' : 'Another problem'}
          </button>
          {onAsk && <button type="button" className="xw-link" onClick={() => onAsk(`I'm stuck on "${pick.title}". Give me one small nudge, not the answer.`)}>Ask for a nudge</button>}
          {onAsk && card && (
            <button type="button" className="xw-link" onClick={() => onAsk(`Use the agentic-journal-learning-card skill: add 3 more items like "${pick.title}" (${pick.slug}) to learning card ${card.card.id}, same topic and kind, different numbers.`)}>More like this</button>
          )}
        </span>
      </div>
      {repickError !== '' && <p className="xw-err" role="alert">{repickError}</p>}

      {pick.post && pick.post.sections.length > 0 && <PostView post={pick.post} acts={NO_ACTS} math={card !== null} />}

      {item && item.answer.length > 0 && <Answer blocks={item.answer} />}

      <Report lc={lc} view={view} card={card} pick={pick} doneToday={doneToday} onDone={onDone} />
    </div>
  );
}

/** A card's worked answer: closed until he asks for it, and closed again for every new pick (Today is keyed by it). */
function Answer({ blocks }: { blocks: PostBlock[] }) {
  const [open, setOpen] = React.useState(false);
  const panel = React.useId();
  return (
    <section className="lc-ans" aria-label="The worked answer">
      <button type="button" className="xw-b lc-b lc-ansb" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setOpen((was) => !was)}>
        {open ? 'Hide the worked answer' : 'Show the worked answer'}
      </button>
      {open && <div id={panel} className="lc-ansin"><span className="xw-lab">The worked answer</span><PostBlocks blocks={blocks} math /></div>}
    </section>
  );
}

function Report({ lc, view, card, pick, doneToday, onDone }: { lc: PracticeHandle; view: PracticeView; card: LearnView | null; pick: DayPick; doneToday: boolean; onDone?: () => Promise<void> }) {
  const attempt = view.attempt;
  const reported = attempt !== null && attempt.reported;
  const [editing, setEditing] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const [minutes, setMinutes] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState<'' | 'save' | 'tick' | 'next'>('');
  const [error, setError] = React.useState('');
  const minutesId = React.useId();

  const tick = async (): Promise<string> => {
    if (!onDone) return '';
    try { await onDone(); return ''; } catch (e) { return failure(e); }
  };
  const next = async () => {
    setBusy('next');
    setError('');
    setError(await lc.act({ action: 'next' }) ?? '');
    setBusy('');
  };
  const change = () => {
    if (attempt) { setOutcome(attempt.outcome); setMinutes(attempt.minutes === null ? '' : String(attempt.minutes)); setNote(attempt.note); }
    setError('');
    setEditing(true);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!outcome || busy !== '') return;
    const n = Number(minutes);
    const spent = minutes.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
    setBusy('save');
    setError('');
    const problem = await lc.act({ action: 'report', outcome, minutes: spent, note: note.trim() });
    if (problem) { setError(problem); setBusy(''); return; }
    setEditing(false);
    if (onDone && !doneToday) {
      const missed = await tick();
      if (missed) setError(`Saved, but the task did not check off: ${missed}`);
    }
    setBusy('');
  };
  const checkOff = async () => {
    setBusy('tick');
    setError('');
    const missed = await tick();
    if (missed) setError(`It did not check off: ${missed}`);
    setBusy('');
  };

  if (attempt && reported && !editing) {
    // The moves today's report (or his account) made on this problem.
    const moves = view.changes.filter((c) => c.slug === pick.slug && (c.by === 'report' || c.by === 'account') && dayOf(c.at) === view.date);
    return (
      <section className="lc-say" aria-label="How it went">
        <h4>How it went</h4>
        <div className="lc-said">
          <p>
            <span className={`lc-out ${attempt.outcome}`}><i aria-hidden="true" />{OUTCOME_WORDS[attempt.outcome]}</span>
            {attempt.minutes !== null && <span className="lc-min">{attempt.minutes} min</span>}
            {attempt.wrong !== null && attempt.wrong > 0 && <span className="lc-min">{attempt.wrong} wrong {attempt.wrong === 1 ? 'submission' : 'submissions'} first</span>}
          </p>
          {attempt.note !== '' && <p className="lc-note">{attempt.note}</p>}
        </div>
        {moves.length > 0 ? <Moves view={view} changes={moves} /> : <p className="xw-dim">Your scores have not moved for it yet.</p>}
        <div className="xw-acts lc-row">
          {view.track.more && (
            <button type="button" className="xw-b go lc-b" disabled={busy !== '' || (card !== null && card.left === 0)} onClick={() => void next()}>{busy === 'next' ? 'Picking the next…' : 'Next problem'}</button>
          )}
          {onDone && (doneToday
            ? <span className="lc-ok"><i aria-hidden="true">✓</i>Checked off for today</span>
            : <button type="button" className={`xw-b lc-b${view.track.more ? '' : ' go'}`} disabled={busy !== ''} onClick={() => void checkOff()}>{busy === 'tick' ? 'Checking it off…' : 'Check it off'}</button>)}
          <button type="button" className="xw-link" onClick={change}>Change</button>
          {card && <span className="lc-count">{countWords(card.today, card.left)}</span>}
        </div>
        {error !== '' && <p className="xw-err" role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <section className="lc-say" aria-label="How did it go?">
      <h4>How did it go?</h4>
      {!reported && (view.accepted
        ? <p className="lc-seen">{view.track.name} shows it accepted at {clock(view.accepted.at)}.</p>
        : attempt && <p className="lc-seen">{view.track.name} shows it accepted. Say how it went.</p>)}
      <form className="lc-form" onSubmit={(event) => void save(event)}>
        <div className="lc-choices" role="group" aria-label="How it went">
          {OUTCOMES.map((one) => (
            <button key={one} type="button" className={`lc-choice ${one}`} aria-pressed={outcome === one} onClick={() => setOutcome(one)}>
              <b><i aria-hidden="true" />{OUTCOME_WORDS[one]}</b>
              <small>{OUTCOME_HINTS[one]}</small>
            </button>
          ))}
        </div>
        <div className="lc-fields">
          <div className="lc-mins" role="group" aria-label="Minutes it took">
            <label className="lc-k" htmlFor={minutesId}>Minutes</label>
            <input id={minutesId} type="number" inputMode="numeric" min={1} max={600} step={1} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
            {view.track.quickMinutes.map((m) => (
              <button key={m} type="button" className="xw-chip" aria-pressed={minutes === String(m)} aria-label={`${m} minutes`} onClick={() => setMinutes(String(m))}>{m}</button>
            ))}
          </div>
          <label className="lc-notef">
            <span className="lc-k">Note</span>
            <input type="text" maxLength={240} placeholder="Optional, one line" value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        </div>
        <div className="xw-acts lc-row">
          <button type="submit" className="xw-b go lc-b" disabled={!outcome || busy !== ''}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
          {editing && <button type="button" className="xw-link" onClick={() => { setEditing(false); setError(''); }}>Cancel</button>}
          <span className="xw-dim">{!outcome ? 'Pick one of the three, then save.' : onDone && !doneToday ? 'Saving also checks off today’s task.' : 'Your scores move when you save.'}</span>
        </div>
        {error !== '' && <p className="xw-err" role="alert">{error}</p>}
      </form>
    </section>
  );
}
