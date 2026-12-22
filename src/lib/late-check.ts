// "Does this overdue task still matter?": OpenClaw reads what it can (the task's brief, Canvas, his mail, the jobs
// data), changes nothing, and proposes one verdict that Adamya accepts or declines. A task stays red until he does.
// Pure: no filesystem and no CLI, so the runner (src/app/api/tasks/late-check/run.ts), the route and the tests share it.
import { z } from 'zod';
import { formatWhen, localDateIso } from '@/lib/done-at';
import { validateDueTimeRange } from '@/lib/due-time';
import { localDay, quietHours, waitParty, waitsOnAdamya } from '@/lib/task-work';

export type LateVerdict = 'done' | 'let-go' | 'new-date' | 'keep';
export const LATE_VERDICTS: readonly LateVerdict[] = ['done', 'let-go', 'new-date', 'keep'];

/** What follows a finished task: a dated step, a wait on someone outside ("Dana Whitfield, for the date"), or nothing. */
export type LateNext =
  | { kind: 'step'; text: string; dueDate: string; dueTimeStart?: string; dueTimeEnd?: string }
  | { kind: 'wait'; on: string }
  | { kind: 'nothing' };

export interface LateProposal {
  verdict: LateVerdict;
  completedAt?: string;   // ISO; only for `done`, never in the future
  dueDate?: string;       // YYYY-MM-DD; only for `new-date`, today or later
  reason: string;         // one or two plain sentences, at most 240 chars
  evidence: string[];     // at most 4 lines, each one fact it read, at most 160 chars
  next?: LateNext;        // only for `done`: what his yes sets with it; absent when it is not known
  stillOpen?: true;       // only with a wait: the task is no step of a job, so his yes keeps it open and waiting
}

export const LATE_AUTO_AFTER_DAYS = 3;
export const LATE_RECHECK_DAYS = 7;
export const LATE_DAILY_LIMIT = 4;
export const LATE_PACE_MS = 30 * 60_000;
export const LATE_TURN_TIMEOUT_MS = 10 * 60_000;

const REASON_MAX = 240;
const EVIDENCE_MAX = 4;
const EVIDENCE_LINE_MAX = 160;
const NOTES_CHARS = 1200;
const NEXT_TEXT_MAX = 200;
const FUTURE_SLACK_MS = 5 * 60_000;
const MAX_DONE_PAST_DAYS = 365;
const DAY_MS = 864e5;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

// ───────────── the prompt ─────────────

export interface LateCheckTaskInput {
  title: string;
  notes?: string;
  dueLabel: string;       // "Fri Nov 20, 11:59 PM"
  overdueFor: string;     // "10 days"
  listType: 'have-to-do' | 'want-to-do';
  projects?: string[];
}

export function buildLateCheckPrompt(input: { task: LateCheckTaskInput; taskId: string; journalUrl: string; now: Date }): string {
  const { task } = input;
  const notes = (task.notes ?? '').trim();
  const notesHead = notes.length > NOTES_CHARS ? `${notes.slice(0, NOTES_CHARS)}…` : notes;
  const base = input.journalUrl.replace(/\/$/, '');
  return `Agentic Journal is asking you to check one of Adamya's tasks that went overdue: does it still matter, and what should happen to it? You only propose; he accepts or declines your answer himself.

READ ONLY. You may read: the task's brief at ${base}/api/tasks/brief?id=${encodeURIComponent(input.taskId)} (an HTTP GET), Canvas (for a course assignment: was it submitted, is it still open for late work, was it moved or dropped; open a new tab in your browser and close it when you are done, and leave other tabs alone), his Rutgers email (read only), and the Journal's jobs data (for an application or online assessment). Change NOTHING anywhere: no task, journal, Canvas, email or file changes, no submissions, no messages or replies to anyone, no drafts. Your reply is the only thing you produce.

Now: ${input.now.toString()}
Task: ${oneLine(task.title)}
List: ${task.listType}${task.projects?.length ? `\nProjects: ${task.projects.join(', ')}` : ''}
Was due: ${task.dueLabel} (overdue for ${task.overdueFor})
Notes:
${notesHead || '(none)'}

Choose ONE verdict:
- "done": you found evidence it was already done (a submission on Canvas, a sent email, a completed assessment). Give "completedAt", when it was done, as ISO 8601 with offset; not in the future.
  If you also read what comes after it, add "next", exactly one of: {"kind":"step","text":"<the next thing to do, in a few words>","dueDate":"YYYY-MM-DD","dueTimeStart":"HH:MM","dueTimeEnd":"HH:MM"} for a dated step (New York time; leave the times out when there are none), {"kind":"wait","on":"<who has to act next, and for what>"} when someone other than Adamya has to act first, or {"kind":"nothing"} when it clearly ends here. His yes sets it. Leave "next" out when you did not read it; never guess it.
- "let-go": it is no longer possible or worth doing: the window closed, it was cancelled, or something else superseded it.
- "new-date": it is still worth doing and there is a real new date to aim for (an extension, a late-work deadline, a rescheduled date). Give "dueDate" as YYYY-MM-DD, today or later, and say in "reason" where that date comes from.
- "keep": it still matters and nothing you found changes it.

"evidence": up to ${EVIDENCE_MAX} short lines, each one fact you actually read, with its date and where you read it (e.g. "Canvas: submitted Nov 18, 9:12 PM"). Never list a guess as evidence. If you could not check anything, say so in "reason", leave "evidence" empty and answer "keep".
"reason": one or two plain sentences for Adamya, at most ${REASON_MAX} characters.

Reply with ONLY one JSON object, no prose and no code fence:
{"verdict":"done"|"let-go"|"new-date"|"keep","completedAt":"<ISO 8601, only for done>","dueDate":"<YYYY-MM-DD, only for new-date>","reason":"<plain words>","evidence":["<fact you read, with its date>"],"next":<only for done, and only when you read it>}`;
}

/** "10 days", "2 days", "20 hours": how long it has been overdue, for the prompt. */
export function overdueLabel(hours: number): string {
  const h = Math.abs(hours);
  if (h < 36) return `${Math.max(1, Math.round(h))} hours`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
}

/** "Fri Nov 20, 11:59 PM", with a note when the time was assumed. */
export function dueLabelFor(due: Date, implied: boolean): string {
  return `${formatWhen(due)}${implied ? ' (assumed: three days after the invite; no deadline was stated)' : ''}`;
}

// ───────────── the reply ─────────────

const ReplySchema = z.object({
  verdict: z.string().transform((v) => v.trim().toLowerCase()).pipe(z.enum(['done', 'let-go', 'new-date', 'keep'])),
  completedAt: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  reason: z.string(),
  evidence: z.array(z.string()).nullable().optional(),
  next: z.unknown(),
});
const NextSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('step'), text: z.string(), dueDate: z.string(),
    dueTimeStart: z.string().nullable().optional(), dueTimeEnd: z.string().nullable().optional(),
  }),
  z.object({ kind: z.literal('wait'), on: z.string() }),
  z.object({ kind: z.literal('nothing') }),
]);

function isRealDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** What follows, as the reply says it. Anything that is not a usable one is not known: the verdict still stands. */
function readNext(raw: unknown, now: Date): LateNext | undefined {
  const parsed = NextSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const next = parsed.data;
  if (next.kind === 'nothing') return next;
  if (next.kind === 'wait') {
    const on = clip(waitParty(oneLine(next.on)), EVIDENCE_LINE_MAX);
    // What waits on Adamya himself is something for him to do, not a reply to look for.
    return on && !waitsOnAdamya(on) ? { kind: 'wait', on } : undefined;
  }
  const text = clip(oneLine(next.text), NEXT_TEXT_MAX), dueDate = next.dueDate.trim();
  const dueTimeStart = next.dueTimeStart?.trim() || undefined, dueTimeEnd = next.dueTimeEnd?.trim() || undefined;
  if (!text || !isRealDay(dueDate) || dueDate < localDateIso(now) || !validateDueTimeRange(dueTimeStart, dueTimeEnd).valid) return undefined;
  return { kind: 'step', text, dueDate, ...(dueTimeStart ? { dueTimeStart } : {}), ...(dueTimeEnd ? { dueTimeEnd } : {}) };
}

/** Checks OpenClaw's reply: one verdict, what that verdict needs, a time that is not in the future, a date not past. */
export function validateLateCheckReply(raw: unknown, now: Date): { ok: true; proposal: LateProposal } | { ok: false; problem: string } {
  const parsed = ReplySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problem: 'reply was not the expected JSON' };
  const value = parsed.data;
  const reason = clip(oneLine(value.reason), REASON_MAX);
  if (!reason) return { ok: false, problem: 'reason is empty' };
  const evidence = (value.evidence ?? [])
    .map((line) => clip(oneLine(line), EVIDENCE_LINE_MAX))
    .filter(Boolean)
    .slice(0, EVIDENCE_MAX);
  const proposal: LateProposal = { verdict: value.verdict, reason, evidence };

  if (value.verdict === 'done') {
    const at = new Date(value.completedAt ?? '');
    if (!value.completedAt || Number.isNaN(at.getTime())) return { ok: false, problem: 'done needs completedAt as a time' };
    if (at.getTime() > now.getTime() + FUTURE_SLACK_MS) return { ok: false, problem: 'completedAt is in the future' };
    if (now.getTime() - at.getTime() > MAX_DONE_PAST_DAYS * DAY_MS) return { ok: false, problem: 'completedAt is too far back' };
    proposal.completedAt = at.toISOString();
    const next = readNext(value.next, now);
    if (next) proposal.next = next;
  }
  if (value.verdict === 'new-date') {
    const day = (value.dueDate ?? '').trim();
    if (!isRealDay(day)) return { ok: false, problem: 'new-date needs dueDate as YYYY-MM-DD' };
    if (day < localDateIso(now)) return { ok: false, problem: 'dueDate has already passed' };
    proposal.dueDate = day;
  }
  return { ok: true, proposal };
}

// ───────────── pacing ─────────────

/** The part of a stored check the pacing reads (see LateCheckRecord in the store). */
export interface LateRecordRef {
  taskId: string;
  status: 'thinking' | 'proposed' | 'failed' | 'accepted' | 'declined';
  due?: string;
  updatedAt: string;
}

export interface LateOverdueRef {
  taskId: string;
  hours: number;          // hours until due; negative when overdue
  fingerprint?: string;   // the task's due as checked (ISO); a task given a new date that went overdue again is new
}

export type LateRuns = { day: string; count: number; lastAt: string } | null;

/**
 * Tasks the automatic check may look at: overdue for 3 days or more, and either never checked or last checked over a
 * week ago with that check settled (accepted, declined or failed). A task whose last check is still thinking or
 * waiting for his answer is never asked about again. A task whose due changed since its last check (fingerprint,
 * compared with the record's `due`) is checked as if new, once that check is settled. Most recently overdue first.
 */
export function lateAutoCandidates<T extends LateOverdueRef>(overdue: T[], records: LateRecordRef[], now: Date): T[] {
  const last = new Map<string, LateRecordRef>();
  for (const r of records) {
    const prev = last.get(r.taskId);
    if (!prev || Date.parse(r.updatedAt) >= Date.parse(prev.updatedAt)) last.set(r.taskId, r);
  }
  return overdue
    .filter((t) => t.hours <= -LATE_AUTO_AFTER_DAYS * 24)
    .filter((t) => {
      const r = last.get(t.taskId);
      if (!r) return true;
      if (r.status === 'thinking' || r.status === 'proposed') return false;
      if (t.fingerprint && r.due && t.fingerprint !== r.due) return true;
      return now.getTime() - Date.parse(r.updatedAt) >= LATE_RECHECK_DAYS * DAY_MS;
    })
    .sort((a, b) => b.hours - a.hours);
}

export type LateRunDecision = 'disabled' | 'running' | 'paced' | 'limit' | 'quiet' | 'idle' | 'run';

/** Whether to start an automatic check now: one at a time, at most one per 30 minutes and 4 a day, never at night. */
export function decideLateRun(input: { now: Date; disabled: boolean; running: boolean; runs: LateRuns; candidates: number }): LateRunDecision {
  if (input.disabled) return 'disabled';
  if (quietHours(input.now)) return 'quiet';
  if (input.running) return 'running';
  const t = input.now.getTime();
  if (input.runs?.lastAt && t - Date.parse(input.runs.lastAt) < LATE_PACE_MS) return 'paced';
  if (input.runs?.day === localDay(input.now) && input.runs.count >= LATE_DAILY_LIMIT) return 'limit';
  if (input.candidates === 0) return 'idle';
  return 'run';
}

/** The pacing record after starting a check now. */
export function countLateRun(runs: LateRuns, now: Date): NonNullable<LateRuns> {
  const day = localDay(now);
  return { day, count: (runs?.day === day ? runs.count : 0) + 1, lastAt: now.toISOString() };
}
