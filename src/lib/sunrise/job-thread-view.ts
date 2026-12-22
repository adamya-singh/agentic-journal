// How a job's thread (lib/interviews/thread.ts) is drawn in the task workspace: the rounds rail above the tabs, the
// stage chip in the bar, and a short name for each step's tab.
// Pure: the pane and the tests share it.
import type { JobThreadView, ThreadRound, ThreadStep } from '@/lib/interviews/thread';

/** What OpenClaw's work record says the job waits on, when it waits. */
export interface ThreadWait { on: string; since: string; checkAfter: string }

const NEW_YORK = 'America/New_York';
const dayOf = (at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: NEW_YORK, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));

/** A day in words, as the pane says days: "today", "tomorrow", "yesterday", else "Dec 2". Empty when there is none. */
export function dayWords(iso: string | undefined, now = Date.now()): string {
  const at = Date.parse(iso ?? '');
  if (!Number.isFinite(at)) return '';
  const day = dayOf(at), today = dayOf(now);
  if (day === today) return 'today';
  if (day === dayOf(now + 864e5)) return 'tomorrow';
  if (day === dayOf(now - 864e5)) return 'yesterday';
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: NEW_YORK });
}

/** A round that has taken place, whether or not it is written up yet. */
export const roundDone = (round: Pick<ThreadRound, 'state'>) => round.state === 'done' || round.state === 'capture' || round.state === 'unrecorded';

export interface RailStop { key: string; label: string; note: string; state: 'did' | 'now' | '' }

/**
 * The stops of the rounds rail: when he applied, then each round. Done rounds are ticked; the first one that is
 * not done is where the job is now. When every round is done and the job waits on someone, the wait is the last
 * stop and the one it is at. A round whose time passed without a sign that it was held is not ticked and says so; the
 * job is there only while nothing came after it.
 */
export function railStops(thread: Pick<JobThreadView, 'rounds' | 'steps' | 'stageLabel' | 'appliedAt'>, waiting: ThreadWait | null, now = Date.now()): RailStop[] {
  const stops: RailStop[] = [];
  if (thread.appliedAt) stops.push({ key: 'applied', label: 'Applied', note: dayWords(thread.appliedAt, now), state: 'did' });
  let here = false;
  for (const [i, round] of thread.rounds.entries()) {
    const done = roundDone(round);
    const passed = round.state === 'unconfirmed';
    const behind = passed && (!!waiting || i < thread.rounds.length - 1);
    const step = round.stepTaskId ? thread.steps.find((one) => one.taskId === round.stepTaskId) : undefined;
    const date = round.at ? dayWords(round.at, now) : 'not booked';
    stops.push({
      key: round.id, label: round.name,
      note: passed ? `${date} · not confirmed` : step && !step.open && done ? `${date} · task done` : date,
      state: done ? 'did' : here || behind ? '' : 'now',
    });
    if (!done && !behind) here = true;
  }
  if (!here && waiting) stops.push({ key: 'waiting', label: thread.stageLabel, note: `waiting on ${partyName(waiting.on)}`, state: 'now' });
  return stops;
}

/**
 * Who a wait is on, short enough to sit under a stop of the rail: the first party named, without an address or
 * what is expected of them ("Francesca Tommolini (francesca@…) and HUD engineering team review of …" is
 * "Francesca Tommolini"). The strip above the chats says the whole of it.
 */
export function partyName(on: string): string {
  const first = on.split(/\s*[(,;:]|\s+and\s+|\s+for\s+|\s+to\s+/i)[0].trim() || on.trim();
  return first.length <= 30 ? first : `${first.slice(0, 29).trimEnd()}…`;
}

/** The stage chip in the bar, and what goes beside it: the stage, and while the job waits, since when and the next look. */
export function stageChip(stageLabel: string, waiting: ThreadWait | null, now = Date.now()): { text: string; waits: boolean; where: string } {
  if (!waiting) return { text: stageLabel, waits: false, where: '' };
  const since = dayWords(waiting.since, now), again = dayWords(waiting.checkAfter, now);
  return { text: since ? `${stageLabel} · waiting since ${since}` : `${stageLabel} · waiting`, waits: true, where: again ? `looks again ${again}` : '' };
}

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

/**
 * A short name for a step's tab: the round it was made for, else its own words without what is in brackets
 * ("Prep for Pragmatike intro chat (recruiter …)" is "Prep for Pragmatike intro chat").
 */
export function stepLabel(step: Pick<ThreadStep, 'text' | 'roundId' | 'kind'>, rounds: Pick<ThreadRound, 'id' | 'name'>[]): string {
  const round = step.roundId ? rounds.find((one) => one.id === step.roundId) : undefined;
  if (round?.name.trim()) return clip(round.name.trim(), 36);
  const words = step.text.replace(/\s*\([^)]*\)?/g, '').replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return clip(words || step.text.trim() || (step.kind === 'assessment' ? 'Assessment' : 'Step'), 36);
}

/** "08:30" as "8:30 AM"; anything else as it came. */
export function clockWords(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm.trim();
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** A day the journal keeps as "2026-12-01" (his own day), in words: "Today", "Tomorrow", "Yesterday", else "Dec 1". */
function dateWords(date: string, now: number): string {
  if (date === dayOf(now)) return 'Today';
  if (date === dayOf(now + 864e5)) return 'Tomorrow';
  if (date === dayOf(now - 864e5)) return 'Yesterday';
  const at = Date.parse(`${date}T12:00:00Z`);
  return Number.isFinite(at) ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : date;
}

/**
 * When a step is, for the head of its tab: an open one's due day and time ("Today · 8:30 AM–8:50 AM", "No date"),
 * a finished one's "Done · today 8:50 AM".
 */
export function stepWhen(step: Pick<ThreadStep, 'open' | 'dueDate' | 'dueTime' | 'completedAt'>, now = Date.now()): string {
  if (!step.open) {
    const at = Date.parse(step.completedAt ?? '');
    if (!Number.isFinite(at)) return 'Done';
    const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: NEW_YORK });
    return `Done · ${dayWords(step.completedAt, now)} ${time}`;
  }
  if (!step.dueDate) return 'No date';
  const time = step.dueTime ? step.dueTime.split(/\s*[–-]\s*/).map(clockWords).join('–') : '';
  return time ? `${dateWords(step.dueDate, now)} · ${time}` : dateWords(step.dueDate, now);
}

/** The tab a step is shown in. */
export const stepSheetId = (taskId: string) => `step:${taskId}`;
