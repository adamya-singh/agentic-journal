// Runs OpenClaw's check on an overdue task (src/lib/late-check.ts) and applies the proposal once Adamya accepts it.
// A check starts from his Check button (POST /api/tasks/late-check) or by itself for a task overdue 3 days or more
// (`runLateChecksIfDue`, from the periodic reconcile): at most one at a time, one per 30 minutes and 4 a day, never
// 23:00–08:00, and a task is not asked about again within 7 days. The turn may read and changes nothing; nothing
// about the task changes until he accepts. LATE_CHECK_DISABLED=1 turns the automatic runs off.
import { NextRequest } from 'next/server';
import { extractJsonObject, formatWhen, localDateIso } from '@/lib/done-at';
import { lateNextWords } from '@/lib/sunrise/late-check-view';
import { impliedOaDue, parseDue, shortenTask } from '@/lib/horizon';
import {
  buildLateCheckPrompt,
  countLateRun,
  decideLateRun,
  dueLabelFor,
  lateAutoCandidates,
  overdueLabel,
  validateLateCheckReply,
  LATE_TURN_TIMEOUT_MS,
  type LateRunDecision,
} from '@/lib/late-check';
import { runOpenClawAgentTurn } from '@/lib/openclaw-agent';
import { isOpenClawCliAvailable } from '@/lib/openclaw-cron';
import { JOURNAL_LOOPBACK } from '@/lib/same-origin';
import type { ListType, Task } from '@/lib/types';
import { POST as letGoRoute } from '../let-go/route';
import { readGeneralTasks } from '../today/today-store-utils';
import { waitProblem } from '../work/actions';
import { stepsBeingAsked, waitingOnlyIds } from '../work/part-done';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { finishOnYes } from '../steps/yes';
import { POST as updateRoute } from '../update/route';
import type { DoneReceipt } from '../done-at/apply';
import {
  checksOnly,
  isOpenLate,
  mutateLateChecks,
  readLateChecks,
  readLateRecords,
  updateLateCheck,
  type LateCheckRecord,
} from './store';

export interface LateCheckDeps {
  available: () => boolean;
  turn: (input: { message: string; sessionKey: string; timeoutMs: number }) => Promise<string>;
  journalUrl: string;
  /** The clock the turn stamps its answer with; tests fix it. */
  now?: () => Date;
}

export const lateCheckCliDeps: LateCheckDeps = {
  available: isOpenClawCliAvailable,
  turn: (input) => runOpenClawAgentTurn(input),
  journalUrl: JOURNAL_LOOPBACK,
};

export const lateCheckDisabled = () => process.env.LATE_CHECK_DISABLED === '1';
export const lateSessionKey = (taskId: string, at: Date) => `agent:main:cron:journal-late-check-${taskId}-${at.getTime()}`;

// ───────────── overdue tasks ─────────────

export interface OverdueTask {
  task: Task;
  listType: ListType;
  due: Date;
  implied: boolean;     // an OA's assumed deadline (invite + 3 days), as the home page shows it
  hours: number;        // negative: hours past due
}

function flatten(tasks: Task[]): Task[] {
  const out: Task[] = [];
  const walk = (list: Task[]) => list.forEach((t) => { out.push(t); if (t.childTasks?.length) walk(t.childTasks); });
  walk(tasks);
  return out;
}

/**
 * Open, dated, non-daily tasks on both lists, with the due the home page uses for them. A task whose own part is
 * done and that only waits on someone outside (`waitingOnlyIds`) is left out: its date passing is not his to clear.
 */
function datedTasks(now: Date, waitingOnly: ReadonlySet<string> = waitingOnlyIds()): OverdueTask[] {
  const out: OverdueTask[] = [];
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    for (const task of flatten(readGeneralTasks(listType).tasks)) {
      if (task.completed || task.isDaily || waitingOnly.has(task.id)) continue;
      let due = parseDue(task);
      let implied = false;
      if (!due && listType === 'have-to-do') {
        due = impliedOaDue(task);
        implied = !!due;
      }
      if (!due) continue;
      out.push({ task, listType, due, implied, hours: (due.getTime() - now.getTime()) / 36e5 });
    }
  }
  return out;
}

/** Every overdue task, most recently overdue first. One he is already being asked about ("did it take place?") is left out. */
export function overdueTasks(now: Date): OverdueTask[] {
  const asked = stepsBeingAsked();
  return datedTasks(now).filter((t) => t.hours < 0 && !asked.has(t.task.id)).sort((a, b) => b.hours - a.hours);
}

// ───────────── starting and running a check ─────────────

const CARD_OPEN = 'OpenClaw already asks you whether it is done: answer that instead';
const ASKED_ALREADY = 'OpenClaw already asks you whether it took place: answer that instead';

export type LateStartResult =
  | { ok: true; record: LateCheckRecord }
  | { ok: false; code: 'not-found' | 'not-overdue' | 'busy'; error: string };

/**
 * Creates the `thinking` record for one overdue task and returns it; the turn itself is `runLateCheckTurn`.
 * Refuses a task that is not open, has no date, or is not overdue, and one already being checked. A proposal or
 * failure still open for the task is closed (declined): one open check per task.
 */
export function startLateCheck(taskId: string, opts: { auto: boolean }, now = new Date()): LateStartResult {
  // Looked up with the waiting-only tasks kept in, so one of them is refused as not overdue rather than not found.
  const waitingOnly = waitingOnlyIds();
  const found = datedTasks(now, new Set()).find((t) => t.task.id === taskId);
  if (!found) return { ok: false, code: 'not-found', error: 'That task is not on your lists with a due date' };
  if (waitingOnly.has(taskId)) return { ok: false, code: 'not-overdue', error: 'That task is not overdue: your part is done and it only waits on a reply' };
  if (found.hours >= 0) return { ok: false, code: 'not-overdue', error: 'That task is not overdue' };
  if (stepsBeingAsked().has(taskId)) return { ok: false, code: 'busy', error: ASKED_ALREADY };
  const at = now.toISOString();
  return mutateLateChecks((data) => {
    const open = data.records.filter((r) => r.taskId === taskId && isOpenLate(r));
    if (open.some((r) => r.status === 'thinking')) {
      return { ok: false as const, code: 'busy' as const, error: 'OpenClaw is already checking that task' };
    }
    // Closing his card here would count as his Not yet.
    if (open.some((r) => r.card)) return { ok: false as const, code: 'busy' as const, error: CARD_OPEN };
    for (const r of open) Object.assign(r, { status: 'declined', updatedAt: at });
    const record: LateCheckRecord = {
      id: crypto.randomUUID(),
      taskId,
      listType: found.listType,
      title: found.task.text,
      short: shortenTask(found.task.text).short,
      due: found.due.toISOString(),
      auto: opts.auto,
      status: 'thinking',
      sessionKey: lateSessionKey(taskId, now),
      createdAt: at,
      updatedAt: at,
    };
    data.records.push(record);
    return { ok: true as const, record };
  }, now);
}

/** Ends the turn that `sessionKey` started, unless the record moved on meanwhile (closed, retried, expired). */
function settle(id: string, sessionKey: string, change: Partial<LateCheckRecord>, now: Date): void {
  updateLateCheck(id, (r) => (r.status === 'thinking' && r.sessionKey === sessionKey
    ? { ...r, ...change, updatedAt: now.toISOString() }
    : r), now);
}

/** Asks OpenClaw about one thinking record and stores the proposal, or the failure. Never throws. */
export async function runLateCheckTurn(recordId: string, deps: LateCheckDeps = lateCheckCliDeps): Promise<void> {
  const clock = deps.now ?? (() => new Date());
  let record: LateCheckRecord | undefined;
  try {
    const now = clock();
    record = readLateRecords(now).find((r) => r.id === recordId);
    if (!record || record.status !== 'thinking') return;
    const { sessionKey } = record;
    // A check already started finishes even if the task has since come to wait only on a reply.
    const found = datedTasks(now, new Set()).find((t) => t.task.id === record!.taskId);
    if (!found) {
      settle(recordId, sessionKey, { status: 'failed', error: 'That task is no longer on your lists.' }, clock());
      return;
    }
    if (!deps.available()) {
      settle(recordId, sessionKey, { status: 'failed', error: 'OpenClaw couldn’t be reached.' }, clock());
      return;
    }
    const message = buildLateCheckPrompt({
      task: {
        title: found.task.text,
        notes: found.task.notesMarkdown,
        dueLabel: dueLabelFor(found.due, found.implied),
        overdueFor: overdueLabel(found.hours),
        listType: found.listType,
        projects: found.task.projects,
      },
      taskId: found.task.id,
      journalUrl: deps.journalUrl,
      now,
    });
    let reply: string;
    try {
      reply = await deps.turn({ message, sessionKey, timeoutMs: LATE_TURN_TIMEOUT_MS });
    } catch (error) {
      console.error(`late-check ${recordId}: OpenClaw turn failed:`, error);
      settle(recordId, sessionKey, { status: 'failed', error: 'OpenClaw couldn’t be reached.' }, clock());
      return;
    }
    const checked = validateLateCheckReply(extractJsonObject(reply), clock());
    if (!checked.ok) {
      console.warn(`late-check ${recordId}: unusable OpenClaw reply (${checked.problem}):`, reply.slice(0, 500));
      settle(recordId, sessionKey, { status: 'failed', error: 'OpenClaw’s answer couldn’t be read.' }, clock());
      return;
    }
    const { proposal } = checked;
    if (proposal.next?.kind === 'wait') {
      const threadId = adoptedThreadOf(record.taskId);
      // A wait no record can keep (he said hands off, the job is closed) is not offered.
      if (waitProblem(threadId ?? record.taskId, proposal.next.on)) delete proposal.next;
      else if (!threadId) proposal.stillOpen = true;
    }
    settle(recordId, sessionKey, { status: 'proposed', proposal, error: undefined }, clock());
  } catch (error) {
    console.error(`late-check ${recordId}: failed:`, error);
    try {
      if (record) settle(recordId, record.sessionKey, { status: 'failed', error: 'The check failed.' }, clock());
    } catch {
      // nothing more to do; the stuck-turn timeout fails it later
    }
  }
}

// ───────────── his answer ─────────────

export type LateAnswerResult =
  | { ok: true; record: LateCheckRecord; undo?: DoneReceipt }
  | { ok: false; code: 'not-found' | 'conflict' | 'failed'; error: string };

function openRecord(id: string, now: Date): LateCheckRecord | undefined {
  return readLateRecords(now).find((r) => r.id === id && isOpenLate(r));
}

/** One of the routes that change a task, called as the page would call it. Throws its error. */
async function call(route: (request: NextRequest) => Promise<Response>, body: Record<string, unknown>): Promise<void> {
  const response = await route(new NextRequest(`${JOURNAL_LOOPBACK}/api/tasks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  const json = await response.json().catch(() => null) as { success?: boolean; error?: unknown } | null;
  if (!response.ok || !json?.success) throw new Error(typeof json?.error === 'string' ? json.error : 'It could not be saved');
}

function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return formatWhen(new Date(y, m - 1, d)).replace(/, .*$/, '');
}

/**
 * Applies the proposal: done → completed at that time (and logged in that day's journal), with what follows it when
 * the check named that; let-go → taken out with
 * the reason "OpenClaw checked: …"; new-date → the due date moves (the due time stays); keep → nothing. The record
 * becomes accepted with a one-line receipt. If applying fails the record stays proposed and the error is returned.
 */
export async function acceptLateCheck(recordId: string, now = new Date()): Promise<LateAnswerResult> {
  const record = openRecord(recordId, now);
  if (!record) return { ok: false, code: 'not-found', error: 'That check is no longer open' };
  const proposal = record.proposal;
  if (record.status !== 'proposed' || !proposal) return { ok: false, code: 'conflict', error: 'There is no proposal to accept yet' };

  let receipt: string;
  let undo: DoneReceipt | undefined;
  try {
    if (proposal.verdict === 'done') {
      const completedAt = new Date(proposal.completedAt ?? record.card?.foundAt ?? '');
      if (Number.isNaN(completedAt.getTime())) throw new Error('The proposal has no finish time');
      const result = await finishOnYes({
        taskId: record.taskId, listType: record.listType, completedAt, evidence: proposal.evidence.join('; ') || proposal.reason,
        ...(proposal.next ? { next: proposal.next } : {}), ...(record.card ? { said: record.card.said } : {}),
      }, now);
      if (!result.ok) throw new Error(result.error);
      if (record.card) undo = result.receipt;
      const next = result.next ? lateNextWords(result.next) : '';
      receipt = (result.stillOpen ? `Still open, ${next}` : `Marked done at ${formatWhen(completedAt)}${next ? `; ${result.next?.kind === 'step' ? `next: ${next}` : next}` : ''}`) + (result.waitDropped ? `. ${result.waitDropped}` : '');
    } else if (proposal.verdict === 'let-go') {
      await call(letGoRoute, { taskId: record.taskId, listType: record.listType, reason: `OpenClaw checked: ${proposal.reason}` });
      receipt = 'Let go';
    } else if (proposal.verdict === 'new-date') {
      const dueDate = proposal.dueDate ?? '';
      if (!dueDate) throw new Error('The proposal has no date');
      if (dueDate < localDateIso(now)) throw new Error('That date has already passed');
      await call(updateRoute, { taskId: record.taskId, listType: record.listType, dueDate });
      receipt = `Due ${shortDay(dueDate)} now`;
    } else {
      receipt = 'Kept as it is';
    }
  } catch (error) {
    return { ok: false, code: 'failed', error: error instanceof Error ? error.message : String(error) };
  }

  const done = updateLateCheck(recordId, (r) => ({ ...r, status: 'accepted', receipt, updatedAt: now.toISOString() }), now);
  return done ? { ok: true, record: done, ...(undo ? { undo } : {}) } : { ok: false, code: 'not-found', error: 'That check is no longer open' };
}

/** Drops the proposal (or the failed check); the task is untouched. */
export function declineLateCheck(recordId: string, now = new Date()): LateAnswerResult {
  if (!openRecord(recordId, now)) return { ok: false, code: 'not-found', error: 'That check is no longer open' };
  const record = updateLateCheck(recordId, (r) => ({ ...r, status: 'declined', updatedAt: now.toISOString() }), now);
  return record ? { ok: true, record } : { ok: false, code: 'not-found', error: 'That check is no longer open' };
}

/** Starts the check over (a failed one, or a proposal he wants redone); run the turn with `runLateCheckTurn`. */
export function retryLateCheck(recordId: string, now = new Date()): LateAnswerResult {
  const existing = openRecord(recordId, now);
  if (!existing) return { ok: false, code: 'not-found', error: 'That check is no longer open' };
  if (existing.status === 'thinking') return { ok: false, code: 'conflict', error: 'OpenClaw is still checking' };
  if (existing.card) return { ok: false, code: 'conflict', error: CARD_OPEN };
  if (stepsBeingAsked().has(existing.taskId)) return { ok: false, code: 'conflict', error: ASKED_ALREADY };
  const record = updateLateCheck(recordId, (r) => {
    const next: LateCheckRecord = { ...r, status: 'thinking', sessionKey: lateSessionKey(r.taskId, now), updatedAt: now.toISOString() };
    delete next.proposal;
    delete next.error;
    return next;
  }, now);
  return record ? { ok: true, record } : { ok: false, code: 'not-found', error: 'That check is no longer open' };
}

// ───────────── the automatic run ─────────────

const STATE = Symbol.for('agentic-journal.late-check');
function state(): { running: boolean } {
  const g = globalThis as { [STATE]?: { running: boolean } };
  return (g[STATE] ??= { running: false });
}

export interface LateRunResult {
  decision: LateRunDecision | 'no-cli' | 'checked' | 'failed';
  taskId?: string;
  status?: LateCheckRecord['status'];
  error?: string;
}

/**
 * Checks one overdue task by itself when one is due: overdue 3 days or more, not checked in the last 7 days, at most
 * one at a time, one per 30 minutes and 4 a day, never at night. The run is counted before the turn, so a turn that
 * dies with the server still paces the next one. Never throws; safe to call on every tick.
 */
export async function runLateChecksIfDue(now = new Date(), deps: LateCheckDeps = lateCheckCliDeps): Promise<LateRunResult> {
  const s = state();
  let mine = false;
  try {
    if (lateCheckDisabled()) return { decision: 'disabled' };
    if (!deps.available()) return { decision: 'no-cli' };
    const records = readLateRecords(now);
    const runs = readLateChecks().meta.runs;
    const running = s.running || records.some((r) => r.status === 'thinking');
    // The cheap reasons first: the task lists are read only when a check could start.
    const early = decideLateRun({ now, disabled: false, running, runs, candidates: 1 });
    if (early !== 'run') return { decision: early };
    const candidates = lateAutoCandidates(
      overdueTasks(now).map((t) => ({ taskId: t.task.id, hours: t.hours, fingerprint: t.due.toISOString() })),
      checksOnly(records),
      now,
    );
    const decision = decideLateRun({ now, disabled: false, running, runs, candidates: candidates.length });
    if (decision !== 'run') return { decision };

    s.running = mine = true;
    mutateLateChecks((d) => { d.meta.runs = countLateRun(d.meta.runs, now); }, now);
    const started = startLateCheck(candidates[0].taskId, { auto: true }, now);
    if (!started.ok) return { decision: 'failed', taskId: candidates[0].taskId, error: started.error };
    await runLateCheckTurn(started.record.id, deps);
    const final = readLateChecks().records.find((r) => r.id === started.record.id);
    return { decision: 'checked', taskId: started.record.taskId, status: final?.status };
  } catch (error) {
    console.error('Late check failed:', error);
    return { decision: 'failed', error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (mine) s.running = false;
  }
}
