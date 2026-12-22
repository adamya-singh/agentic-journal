'use client';

// A job's thread in the task workspace (lib/interviews/thread.ts): the workspace belongs to the job, its dated
// rounds are steps (journal tasks), and a wait is a state of the job. TaskPane draws it with what is here: the
// rounds rail above the tabs, the Overview tab, and the head of each step's tab with that step's own Done and Let
// go. Everything is drawn in the pane's own vocabulary (its path, its windows, its chips).
import React from 'react';
import type { JobThreadView, ThreadAdvance, ThreadStep } from '@/lib/interviews/thread';
import type { IconName } from '@/lib/shapes/catalog';
import { iconOf } from '@/lib/shapes/render';
import { dayWords, railStops, roundDone, stepWhen, type ThreadWait } from '@/lib/sunrise/job-thread-view';
import { movedWords, showsMoved } from '@/lib/sunrise/step-advance-view';

export const JOB_THREAD_CSS = `
/* A job's thread: the stage chip, waiting, with a hollow ring; a step's done chip and tab badge in green. */
.srp-due.srw-wait{display:inline-flex;align-items:center;gap:7px;color:var(--a);background:#fff;border-color:color-mix(in srgb,var(--a) 50%,transparent)}
.srw-ring{flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:#fff;border:1.5px solid var(--a);box-sizing:border-box}
.srp-due.srw-done{background:#1f8a52;border-color:#1f8a52;color:#fff}
.srw-tab small.srw-ok,.srw-tab[aria-selected=true] small.srw-ok{background:#1f8a52;color:#fff}
.srp-acts a.srw-out{display:inline-flex;align-items:center;border-radius:999px;padding:7px 15px;font:500 13px var(--sans);text-decoration:none;color:#22130a;border:1px solid rgba(40,22,10,.22);background:linear-gradient(180deg,#fff,#f1ece5);box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(40,22,10,.12),0 6px 12px -8px rgba(40,22,10,.4)}
.srp-acts a.srw-out:hover{background:linear-gradient(180deg,#fff,#f6f2ec);border-color:rgba(40,22,10,.34)}
.srp-acts a.srw-out:active{transform:translateY(2px);box-shadow:inset 0 2px 4px rgba(40,22,10,.2)}
/* The rounds rail, above the tabs. */
.srw-rail{flex:none;max-width:900px;padding:2px 26px 12px;overflow-x:auto;scrollbar-width:none}
.srw-rail::-webkit-scrollbar{display:none}
/* Each stop keeps 110px, so a long process scrolls sideways; the rail is never wider than its stops need. */
.srw-rail .srp-path{padding-top:2px}
.srw-rail .srp-path li{min-width:110px}
/* A stop's second line is a date or a name: it wraps inside its stop (three lines at most) and never widens the rail. */
.srw-rail .srp-path li small{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
.cols-1 .srw-rail{padding:0 4px 8px}
/* The head of a step's tab: when it is, what it is, and (open) its own Done and Let go. */
.srw-step{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;font:13.5px/1.4 var(--sans);color:#5b4230}
.srw-step .t{flex:1 1 220px;min-width:0}
.srw-step .srp-acts button{padding:5px 13px;font-size:12.5px}
/* A finished step's work is kept as it was: nothing in it takes typing. */
.srw-frozen{min-width:0;margin:0;padding:0;border:0}
.srw-frozen :disabled{opacity:1;-webkit-text-fill-color:currentColor;cursor:default}
/* The Overview: what comes next, the rounds, what happened, and the casebook's notes. */
.srw-ov ul{margin:0;padding:0;list-style:none}
.srw-ov .srp-steps{gap:7px;font-size:14px}
.srw-ov .srp-steps .d{margin-left:8px;font:11px var(--mono);color:#8a6a52}
.srw-ov .lnk{border:0;background:none;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--a) 45%,transparent);text-underline-offset:3px}
.srw-ov .lnk:hover{color:var(--a)}
.srw-ov .srp-hist{font-size:13.5px;gap:6px}
.srw-ov .srp-hist b{font-weight:600}
.srw-ov .srw-notes{display:flex;flex-wrap:wrap;gap:8px}
/* The step OpenClaw or an employer's email just made: one quiet line saying so, with its Undo. */
.srw-moved{margin:0;font:12.5px/1.4 var(--sans);color:#5b4230;overflow-wrap:anywhere}
.srw-moved button{margin-left:10px;border:0;background:none;padding:0;color:var(--a);font:500 12.5px var(--sans);cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.srw-moved button:disabled{opacity:.55;cursor:default}
.srw-step .srw-moved{flex:1 0 100%}
.cols-1 .srw-moved{font-size:13.5px}
.cols-1 .srw-moved button{min-height:44px;font-size:13.5px}
`;

/**
 * The job's last move, while its line shows: made by OpenClaw or an employer's email less than a week ago, and what it
 * led to still stands: a next step that is open and not started yet (step-advance-view.ts showsMoved), or a wait.
 */
export function shownMove(thread: JobThreadView | null | undefined, now = Date.now()): ThreadAdvance | null {
  const move = thread?.lastAdvance;
  if (!move || !showsMoved(move, now)) return null;
  if (move.waitingOn) return thread.waiting?.on === move.waitingOn ? move : null;
  return thread.steps.some((step) => step.taskId === move.nextTaskId && step.open) ? move : null;
}

/** The move to a new step, said in one line, and its Undo while it can still be taken back. */
export interface MoveLine { move: ThreadAdvance; busy: boolean; onUndo: () => void }
export function MovedLine({ move, busy, onUndo }: MoveLine) {
  return (
    <p className="srw-moved">
      <span title={move.proof}>{movedWords(move)}</span>
      {move.undoable && (
        <button type="button" onClick={onUndo} disabled={busy} title={`${move.already ? '' : 'Open the last step again and '}${move.waitingOn ? `${move.already ? 'End' : 'end'} this wait` : `${move.already ? 'Take' : 'take'} this one away`}`}>{busy ? 'Undoing…' : 'Undo'}</button>
      )}
    </p>
  );
}

/** The job's thread, read when the pane opens and whenever the page's data is read again (`refreshKey`). */
export function useJobThread(id: string | null, refreshKey: unknown): { thread: JobThreadView | null | undefined; reload: () => Promise<void> } {
  const [thread, setThread] = React.useState<JobThreadView | null | undefined>(undefined);
  // Only the newest read is shown: one that set off before an answer can come back after it.
  const reads = React.useRef(0);
  const reload = React.useCallback(async () => {
    if (!id) return;
    const mine = ++reads.current;
    try {
      const json = await fetch(`/api/jobs/thread?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then((r) => r.json());
      if (mine !== reads.current) return;
      if (json?.success && json.data) setThread(json.data as JobThreadView);
      else setThread((was) => was ?? null);
    } catch {
      if (mine === reads.current) setThread((was) => was ?? null);
    }
  }, [id]);
  React.useEffect(() => { void reload(); }, [reload, refreshKey]);
  return { thread: id ? thread : null, reload };
}

/** The rounds as the steps it takes: done ones ticked, the one the job is at lit. */
export function ThreadRail({ thread, waiting }: { thread: JobThreadView; waiting: ThreadWait | null }) {
  const stops = railStops(thread, waiting);
  if (stops.length === 0) return null;
  return (
    <div className="srw-rail" aria-label="The rounds">
      <ol className="srp-path">
        {stops.map((stop) => <li key={stop.key} className={stop.state || undefined}>{stop.label}{stop.note && <small>{stop.note}</small>}</li>)}
      </ol>
    </div>
  );
}

/** A small icon from the shapes bank. */
function Ico({ name }: { name: IconName }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.replaceChildren(iconOf(name));
    return () => host.replaceChildren();
  }, [name]);
  return <span ref={ref} style={{ display: 'contents' }} aria-hidden="true" />;
}

const ROUND_STATE: Record<JobThreadView['rounds'][number]['state'], string> = {
  done: 'done', upcoming: 'booked', capture: 'done, not written up', unconfirmed: 'not confirmed', unscheduled: 'not booked', unrecorded: 'not recorded', cancelled: 'cancelled',
};
/** A progress line as plain words with its bold kept: "**Screen** done" → <b>Screen</b> done. */
const boldOf = (text: string) => text.split(/(\*\*[^*\n]+?\*\*)/g).map((piece, i) => (i % 2 === 1 ? <b key={i}>{piece.slice(2, -2)}</b> : piece));

/**
 * The job's first tab, drawn from the Journal's rules: what comes next (pressing it opens the chat), the rounds
 * and how each stands, what OpenClaw recorded (newest first), and the casebook's notes on the job.
 */
export function ThreadOverview({ thread, waiting, onAsk, onStep, moved }: {
  thread: JobThreadView | null | undefined; waiting: ThreadWait | null; onAsk: () => void; onStep: (taskId: string) => void;
  /** The job's last move, while its line shows. */
  moved?: MoveLine | null;
}) {
  if (thread === undefined) return <div className="srp-col"><section className="srp-work srp-empty"><p>Reading the job…</p></section></div>;
  if (thread === null) return <div className="srp-col"><section className="srp-work srp-empty"><p>Could not read this job from Jobs. Try again in a moment.</p></section></div>;
  const next = thread.progress.next ?? (waiting ? `Waiting on ${waiting.on}` : thread.progress.waitingOn ? `Waiting on ${thread.progress.waitingOn}` : '');
  const done = thread.rounds.filter(roundDone).length;
  const log = [...thread.progress.log].reverse();
  const waitingOn = waiting?.on ?? thread.progress.waitingOn;
  return (
    <div className="srp-col srw-ov">
      <section className="srp-work" aria-label="The job">
        {next && (
          <div className="srp-jumprow">
            <button type="button" className="srp-jump" onClick={onAsk} title="Talk to OpenClaw about what comes next"><i className="play" aria-hidden="true">▶</i><span>{next}</span></button>
          </div>
        )}
        {moved && <MovedLine {...moved} />}
        {thread.rounds.length > 0 && (
          <div className="srp-block srp-win win-list">
            <div className="srp-title">
              <Ico name="list" /><b>Rounds</b>
              <span className="r">
                {thread.rounds.length <= 12 && <span className="srp-pips" aria-hidden="true">{thread.rounds.map((round) => <i key={round.id} className={roundDone(round) ? 'on' : undefined} />)}</span>}
                {done} of {thread.rounds.length}
              </span>
            </div>
            <div className="srp-body">
              <ul className="srp-steps">
                {thread.rounds.map((round) => (
                  <li key={round.id} className={roundDone(round) ? 'done' : undefined}>
                    <span>
                      {round.stepTaskId ? <button type="button" className="lnk" onClick={() => onStep(round.stepTaskId!)} title="Open this round's step">{round.name}</button> : round.name}
                      <span className="d">{ROUND_STATE[round.state]}{round.at ? ` · ${dayWords(round.at)}${round.time ? ` ${round.time}` : ''}` : ''}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {(log.length > 0 || waitingOn) && (
          <div className="srp-block srp-win win-notes">
            <div className="srp-title"><Ico name="notes" /><b>What happened</b><span className="r">newest first</span></div>
            <div className="srp-body">
              <ul className="srp-hist">
                {waitingOn && <li><b>Waiting on</b> {waitingOn}{waiting?.since ? ` since ${dayWords(waiting.since)}` : ''}</li>}
                {log.map((line, i) => <li key={i}>{boldOf(line)}</li>)}
              </ul>
            </div>
          </div>
        )}
        {thread.notes.length > 0 && (
          <section className="srp-sec" aria-label="In the casebook">
            <h4>In the casebook</h4>
            <div className="srw-notes srp-links">
              {thread.notes.map((note) => (
                <a key={note.id} href={`${thread.casebookHref}&note=${encodeURIComponent(note.id)}`} title={note.title}><small>{note.kind}</small><span>{note.title}</span></a>
              ))}
            </div>
          </section>
        )}
        {!next && thread.rounds.length === 0 && log.length === 0 && thread.notes.length === 0 && (
          <p className="srp-note">Nothing is recorded for this job yet. Its rounds and notes come from Jobs and the Interviews casebook.</p>
        )}
      </section>
    </div>
  );
}

/**
 * The head of a step's tab: when it is and what it is; an open step has its own Done and Let go, which keep the
 * workspace open. The step the job's last move made says so under it.
 */
export function StepHead({ step, busy, onDone, onLetGo, moved }: { step: ThreadStep; busy: boolean; onDone: () => void; onLetGo: () => void; moved?: MoveLine | null }) {
  return (
    <div className="srw-step">
      <span className={`srp-due${step.open ? '' : ' srw-done'}`}>{stepWhen(step)}</span>
      <span className="t">{step.text}{step.open ? '' : '. Kept as it was when it was done.'}</span>
      {step.open && (
        <span className="srp-acts">
          <button type="button" onClick={onLetGo} disabled={busy} title="No longer worth doing. Takes this step off your lists without counting it as done. The job stays open.">Let go</button>
          <button type="button" className="doneb" onClick={onDone} disabled={busy} title="This step is done. The job stays open.">{busy ? 'Saving…' : 'Done'}</button>
        </span>
      )}
      {moved && <MovedLine {...moved} />}
    </div>
  );
}
