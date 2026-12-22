// A job moved from one step to the next (app/api/jobs/thread/advance.ts), as the page shows it: the quiet line on
// the next step's card and in the job's workspace ("OpenClaw marked “Schedule …” done · Undo"), the "did this step
// take place?" question on the step's own card, and which route undoes a yes to that question.
// Pure: the sky's route, the page and the tests share it.
import type { ThreadAdvance } from '@/lib/interviews/thread';
import type { NeedsYouItem } from '@/lib/task-work';
import type { FormAsk, FormMoved, FormSpec } from './form-spec';

const DAY_MS = 864e5;
/** The line is a receipt, not a record: a week after the move it goes. */
export const MOVED_SHOWN_MS = 7 * DAY_MS;

const newYorkWall = (ms: number) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
};
/** A New York day and clock ("2026-12-14", "11:00") as an instant, in ms; NaN when either is not one. */
export function newYorkMs(day: string, time: string): number {
  const wall = Date.parse(`${day}T${time}:00Z`);
  if (!Number.isFinite(wall)) return NaN;
  let at = wall - (newYorkWall(wall) - wall);
  at = wall - (newYorkWall(at) - at);   // once more, for a day the clocks change
  return at;
}

/**
 * When the next step starts, in ms: its day at its start time ("11:00–11:30" starts at 11:00). A step with a day
 * and no time "starts" when that day is over, so its line stays through the day. NaN with no day.
 */
export function nextStartMs(move: Pick<ThreadAdvance, 'nextDueDate' | 'nextDueTime'>): number {
  if (!move.nextDueDate) return NaN;
  const start = move.nextDueTime?.split(/\s*[–-]\s*/)[0]?.trim();
  if (start && /^\d{1,2}:\d{2}$/.test(start)) return newYorkMs(move.nextDueDate, start.padStart(5, '0'));
  return newYorkMs(move.nextDueDate, '00:00') + DAY_MS;
}

/**
 * Whether the line about a move shows: only a move OpenClaw or an employer's email made (his own yes needs no
 * receipt), that made a next step or a wait, until that step starts and for a week at most.
 */
export function showsMoved(move: Pick<ThreadAdvance, 'at' | 'by' | 'nextTaskId' | 'nextDueDate' | 'nextDueTime' | 'waitingOn'> | undefined, now = Date.now()): boolean {
  if (!move || move.by === 'adamya' || !(move.nextTaskId || move.waitingOn)) return false;
  const at = Date.parse(move.at);
  if (!Number.isFinite(at) || now - at > MOVED_SHOWN_MS) return false;
  const start = nextStartMs(move);
  return !(Number.isFinite(start) && now >= start);
}

/**
 * What the sky's route puts on the next step's form, or in OpenClaw's tray: the move, as the line needs it.
 * `listingId` is null for a task that is no step of a job.
 */
export function formMoved(listingId: string | null, move: ThreadAdvance & { stillOpen?: boolean }): FormMoved | null {
  if (move.by === 'adamya') return null;
  return {
    ...(listingId ? { listingId } : { taskId: move.doneTaskId }), by: move.by, at: move.at, doneText: move.doneText, proof: move.proof, undoable: move.undoable,
    ...(move.nextDueDate ? { nextDueDate: move.nextDueDate } : {}), ...(move.nextDueTime ? { nextDueTime: move.nextDueTime } : {}),
    ...(move.waitingOn ? { waitingOn: move.waitingOn } : {}), ...(move.stillOpen ? { stillOpen: true } : {}),
    ...(move.already ? { already: true } : {}), ...(move.laterRound ? { laterRound: move.laterRound } : {}),
  };
}

/** What the page adds once a move is taken back whose next step was left standing (`data.kept` of its route). */
export const keptWords = (json: { data?: { kept?: string | null } | null } | null | undefined): string => (json?.data?.kept ? `. ${json.data.kept}.` : '');

/** The route that takes a move back, and what the page says once it has. */
export const undoOfMove = (moved: FormMoved): { url: string; body: unknown; said: string } => ({
  ...(moved.listingId
    ? { url: '/api/jobs/thread/advance/undo', body: { listingId: moved.listingId } }
    : { url: '/api/tasks/steps/undo', body: { taskId: moved.taskId } }),
  said: moved.stillOpen ? `Undone: “${stepName(moved.doneText)}” is as it was` : moved.already ? `Undone: what follows “${stepName(moved.doneText)}” is not set any more` : `Undone: “${stepName(moved.doneText) || 'the last step'}” is open again`,
});

const clip = (text: string, limit: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
};
/** A step's name as a line quotes it: without its [Section], at most 60 characters. */
export const stepName = (text: string) => clip(text.replace(/^\s*\[[^\]]*\]\s*/, '') || text, 60);

/**
 * The line's words, before its Undo: "OpenClaw marked “Schedule Oracle pre-screen” done · Oracle: your slot is
 * booked" (the proof clipped), or "From the employer’s email: “Schedule Oracle pre-screen” done". An email about a
 * later round that closed an earlier round's booking step says so: it was not that step's confirmation. A wait that followed is said before the proof.
 * A step that was done before the move is not said to be marked done by it.
 */
export function movedWords(move: { by: FormMoved['by'] | ThreadAdvance['by']; doneText: string; proof: string; laterRound?: string; waitingOn?: string; stillOpen?: boolean; already?: true }): string {
  const step = `“${stepName(move.doneText) || 'the last step'}”`;
  if (move.by === 'email') return move.laterRound ? `From the employer’s email about the next round: ${step} done` : `From the employer’s email: ${step} done`;
  const proof = clip(move.proof, 70);
  const said = move.already
    ? `OpenClaw set what follows ${step}${move.waitingOn ? `: waiting on ${clip(move.waitingOn, 80)}` : ''}`
    : move.waitingOn && move.stillOpen
    ? `OpenClaw set ${step} waiting on ${clip(move.waitingOn, 80)}`
    : `OpenClaw marked ${step} done${move.waitingOn ? `, now waiting on ${clip(move.waitingOn, 80)}` : ''}`;
  return proof ? `${said} · ${proof}` : said;
}

/** A pending "this step took place" question, by the step's task id, with the work record that holds it. */
export function stepAsks(groups: readonly { taskId: string; items: readonly NeedsYouItem[] }[] | undefined): Record<string, FormAsk> {
  const asks: Record<string, FormAsk> = {};
  for (const group of groups ?? []) {
    for (const item of group.items) {
      if (item.kind !== 'done' || !item.step || item.status !== 'pending') continue;
      // The oldest question about a step is the one its card asks.
      if (asks[item.step.taskId]) continue;
      asks[item.step.taskId] = { workId: group.taskId, itemId: item.id, text: item.text, ...(item.step.next ? { next: item.step.next.text } : {}) };
    }
  }
  return asks;
}

/**
 * The forms with what the page knows beyond the sky's read: each step's pending question, and a move's line only
 * while it still shows. The same object when nothing changes, so the sky is not laid out again for nothing.
 */
export function withStepAsks(forms: Record<string, FormSpec>, asks: Record<string, FormAsk>, now = Date.now()): Record<string, FormSpec> {
  let out: Record<string, FormSpec> | null = null;
  const put = (id: string, spec: FormSpec) => { (out ??= { ...forms })[id] = spec; };
  for (const [id, spec] of Object.entries(forms)) {
    const ask = asks[id];
    const moved = spec.moved && showsMoved({ ...spec.moved, nextTaskId: id }, now) ? spec.moved : undefined;
    if (!ask && moved === spec.moved) continue;
    const next: FormSpec = { ...spec, ...(ask ? { ask } : {}) };
    if (moved) next.moved = moved; else delete next.moved;
    put(id, next);
  }
  return out ?? forms;
}

/** How a yes that marked a step done is undone, and what the page says of it. */
export interface StepUndo {
  url: '/api/jobs/thread/advance/undo' | '/api/tasks/done-at/undo';
  body: unknown;
  doneTaskId: string;
  /** "Done: the step." or "Done: the step. Next: Attend Oracle pre-screen." */
  said: string;
}

/**
 * What undoes a yes to "this step took place", from the answer route's data: a yes that also made the next step
 * (`advanced`) is undone as one move, through the job's advance undo (the done-at undo would leave the next step in
 * place); a yes that only marked the step done keeps its done-at receipt. Null when the answer changed nothing.
 */
export function stepUndoOf(
  workId: string,
  data: { receipt?: { taskId: string } | null; advanced?: { doneTaskId: string; nextTaskId: string | null; waitDropped?: string } | null } | null | undefined,
  /** The next step the question named (item.step.next.text), for the words. */
  nextText?: string,
): StepUndo | null {
  const listingId = workId.startsWith('job-') && workId.length > 4 ? workId.slice(4) : null;
  if (data?.advanced && listingId) {
    const next = data.advanced.nextTaskId && nextText ? ` Next: ${stepName(nextText).replace(/[.…]+$/, '')}.` : '';
    return { url: '/api/jobs/thread/advance/undo', body: { listingId }, doneTaskId: data.advanced.doneTaskId, said: `Done: the step.${next}${data.advanced.waitDropped ? ` ${data.advanced.waitDropped}.` : ''}` };
  }
  if (data?.receipt) return { url: '/api/tasks/done-at/undo', body: data.receipt, doneTaskId: data.receipt.taskId, said: 'Done: the step.' };
  return null;
}
