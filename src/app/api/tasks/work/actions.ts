// What the task-worker routes do: claim, the run's updates, Adamya's switch and answers, the views, the progress
// hook and the periodic reconcile. The rules themselves live in src/lib/task-work.ts; this file reads the tasks
// and the other stores they need and writes through mutateTaskWork.
import { randomUUID } from 'crypto';
import { z } from 'zod';
import type { ListType, Task } from '@/lib/types';
import type { JobNextStep } from '@/lib/interviews/thread';
import { taskFingerprint } from '@/lib/brief-agent';
import { isManualBrowserSessionActive } from '@/lib/openclaw-browser';
import { readShortTermCompass } from '@/lib/compass/read';
import { parseProgress, PROGRESS_LINE_MAX } from '@/lib/task-progress';
import {
  addItem,
  approvedItem,
  askAfterSilence,
  askWhetherSent,
  createTaskWork,
  leaseLive,
  migrateWaitOnAdamya,
  nextWaiting,
  pendingItems,
  pickNextTaskWork,
  quietHours,
  recordTaskWorkFailure,
  recoverExpiredLease,
  requireTaskWorkLease,
  setTaskWorkStatus,
  sortVerdict,
  sweepCapToday,
  sweepClaimsToday,
  sweepOrder,
  taskWorkSummary,
  localDay,
  waitOnAdamya,
  waitsOnAdamya,
  TaskWorkError,
  TASK_WORK_LEASE_MS,
  TASK_WORK_REST_MS,
  TASK_WORK_RULES,
  type NeedsYouItem,
  type TaskWork,
  type TaskWorkRef,
  type TaskWorkStatus,
  grantStanding, standingFollowUp, standingLeft, standingRule,
  handedToOpenClaw, replyCheckAfter, sinceWritten, watchRule, withoutSince, WATCH_REFUSED,
} from '@/lib/task-work';
import { sortCounts, sortDomain } from '@/lib/task-sort';
import { loadTaskBrief, openTaskRefs } from '../brief/build';
import { readCurrentTaskIds } from '../current/current-store-utils';
import { jobBrowserBusy } from '../../jobs/application-store-utils';
import { recordTaskProgress } from '../progress/record';
import { liveJobRefs } from '../../jobs/thread/brief';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { adoptedStepIds } from '../../jobs/thread/store';
import { whatFollowsRule } from '../../jobs/thread/finished';
import { JOURNAL_LOOPBACK } from '@/lib/same-origin';
import { cardedTaskIds } from '../late-check/store';
import { mutateTaskWork, readTaskWorkFile, type TaskWorkFile } from './store';

const RELEASE_RETRY_MS = 30 * 60_000;

export const taskWorkDisabled = () => process.env.TASK_WORKER_DISABLED === '1';
export const sweepDisabled = () => process.env.TASK_WORKER_SWEEP_DISABLED === '1';

interface OpenTask { task: Task; listType: ListType }

/**
 * The id OpenClaw's work on a task is kept under: its own, or its job's thread when the task is a step of an
 * adopted one. A step never has a record beside its job's.
 */
export function workId(taskId: string): string {
  const threadId = adoptedThreadOf(taskId);
  // A job with an outcome is no longer worked on: a step left open on it is an ordinary task again.
  return threadId && liveJobRefs().some((r) => r.task.id === threadId) ? threadId : taskId;
}

/** The open task, or the job thread still going, that work on this id is about. */
function workTask(taskId: string): Task | undefined {
  return openTaskRefs().find((r) => r.task.id === taskId)?.task ?? liveJobRefs().find((r) => r.task.id === taskId)?.task;
}

/**
 * What the claim order sees, plus a lookup by id: open tasks, and after them the job threads still going. The
 * open steps of an adopted thread are left out of the order (their work is the thread's), but stay in the lookup.
 */
export function openTasks(): { refs: TaskWorkRef[]; byId: Map<string, OpenTask> } {
  const list = openTaskRefs();
  const jobs = liveJobRefs();
  const steps = jobs.length ? adoptedStepIds() : new Set<string>();
  const current = new Map<string, number>();
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    for (const id of readCurrentTaskIds(listType)) if (!current.has(id)) current.set(id, current.size);
  }
  const index = { 'have-to-do': 0, 'want-to-do': 0 };
  const refs: TaskWorkRef[] = list.map(({ task, listType }) => ({
    taskId: task.id, listType, listIndex: index[listType]++, currentRank: current.get(task.id) ?? null,
    dueDate: task.dueDate, isDaily: task.isDaily, parentTaskId: task.parentTaskId, fingerprint: taskFingerprint(task),
  })).filter((ref) => !steps.has(ref.taskId));
  for (const { task, listType } of jobs) {
    refs.push({ taskId: task.id, listType, listIndex: index[listType]++, currentRank: null, fingerprint: taskFingerprint(task), thread: true });
  }
  return { refs, byId: new Map([...list, ...jobs].map((r) => [r.task.id, r])) };
}

/**
 * Expired leases recovered, waits on Adamya himself (left by an earlier version) turned into a question for him, and
 * three-week silences turned into questions. True when anything changed.
 */
function settle(records: Record<string, TaskWork>, now: Date): boolean {
  let changed = false;
  for (const record of Object.values(records)) {
    if (recoverExpiredLease(record, now)) changed = true;
    if (migrateWaitOnAdamya(record, now)) changed = true;
    if (askAfterSilence(record, now)) changed = true;
  }
  return changed;
}

function effectiveMeta(data: TaskWorkFile): TaskWorkFile['meta'] {
  return { ...data.meta, sweepEnabled: data.meta.sweepEnabled && !sweepDisabled() };
}

/** OpenClaw's browser is in use by Adamya or by a job-application run. */
function browserTaken(now: Date): boolean {
  return isManualBrowserSessionActive(now.getTime()) || jobBrowserBusy(now.getTime());
}

/** Whether a claim now would return a task. For the next stage's cron wake; changes nothing. */
export function taskWorkClaimable(now = new Date()): boolean {
  if (taskWorkDisabled() || browserTaken(now)) return false;
  const data = readTaskWorkFile();
  const records = structuredClone(data.records);
  settle(records, now);
  return pickNextTaskWork(records, openTasks().refs, now, effectiveMeta(data), data.sort) !== null;
}

// ───────────── claim ─────────────

const TASK_MARK = (taskId: string) => `[aj:task:${taskId}]`;

const API_HELP = {
  update: 'POST /api/tasks/work/update { taskId, token, action, ... }; every action needs the lease token',
  actions: [
    'attempted { what, itemId }: before an outward act; itemId must be an approval item Adamya approved',
    'attempted { what, followUp: { to, subject?, body } }: a follow-up under Adamya\'s standing permission (only when the claim carries `standing`); the answer returns the item it recorded',
    'progress { did, next?, waitingOn?, itemId? }: records what was done in the task notes; itemId marks that approved act done',
    'waiting { on, checkAfter? }: closes; waits on someone outside (a person, office, company), the Journal schedules the reply checks. Waiting on Adamya himself is not this: use ask',
    'rest { why, lookAgainAfter? }: closes; nothing to do now (looks again in 30 days unless said)',
    'continue { why? }: closes; another step is worth taking soon',
    'ask { questions }: closes; questions for Adamya',
    'propose { approvals: [{ text, detail: { to?, subject?, body?, channel? } }] }: closes; outward acts for Adamya to approve',
    'looks-done { text }: closes; the task seems finished (never complete it yourself)',
    'retry { why }: closes; this run failed, try again later',
    'release { why? }: closes without an outcome',
  ],
  note: 'Closing actions are refused while an `attempted` act has no `progress` yet, except retry and release, which then ask Adamya whether it went out.',
};

function taskView(open: OpenTask, byId: Map<string, OpenTask>) {
  const { task } = open;
  const parent = task.parentTaskId ? byId.get(task.parentTaskId)?.task : undefined;
  return {
    id: task.id, text: task.text, notesMarkdown: task.notesMarkdown ?? '',
    dueDate: task.dueDate ?? null, dueTimeStart: task.dueTimeStart ?? null, dueTimeEnd: task.dueTimeEnd ?? null,
    projects: task.projects ?? [],
    parent: parent ? { id: parent.id, text: parent.text, notesMarkdown: parent.notesMarkdown ?? '' }
      : task.parentTaskId ? { id: task.parentTaskId, text: task.parentTaskText ?? '', notesMarkdown: '' } : null,
    subtasks: subtasksOf(task, byId).map((c) => ({ id: c.id, text: c.text, completed: !!c.completed, dueDate: c.dueDate ?? null })),
  };
}

/**
 * A task's subtasks. The list files keep subtasks as their own entries with `parentTaskId` (childTasks is only built
 * for display by buildTaskHierarchy), so they are found by parent id; a nested childTasks is read too.
 */
function subtasksOf(task: Task, byId: Map<string, OpenTask>): Task[] {
  const out = new Map<string, Task>();
  for (const { task: t } of byId.values()) if (t.parentTaskId?.trim() === task.id) out.set(t.id, t);
  for (const c of task.childTasks ?? []) if (!out.has(c.id)) out.set(c.id, c);
  return [...out.values()];
}

function compassForAgents(): string {
  try {
    return readShortTermCompass().forAgents;
  } catch {
    return '';
  }
}

/** Never keeps a run from starting. */
function followsRule(taskId: string, record: TaskWork): string | null {
  try {
    return whatFollowsRule(taskId, record, JOURNAL_LOOPBACK);
  } catch (error) {
    console.error('Task work claim: what follows the finished step could not be read:', error);
    return null;
  }
}

export function claimTaskWork(now = new Date()) {
  if (taskWorkDisabled() || browserTaken(now)) return null;
  const { refs, byId } = openTasks();
  const claimed = mutateTaskWork((data) => {
    settle(data.records, now);
    const pick = pickNextTaskWork(data.records, refs, now, effectiveMeta(data), data.sort);
    if (!pick) return null;
    const ref = refs.find((r) => r.taskId === pick.taskId)!;
    let record = data.records[pick.taskId];
    if (!record) {
      // Nobody handed it over, so the sweep may only look and prepare.
      record = data.records[pick.taskId] = createTaskWork('queued', { reason: 'sweep', grant: 'prepare', why: 'the sweep picked it', now });
    } else if (record.status === 'resting') {
      record.reason = 'sweep';
      setTaskWorkStatus(record, 'queued', record.fingerprint !== ref.fingerprint ? 'the task changed' : 'time to look again', now);
    } else if (record.status === 'waiting') {
      record.reason = 'reply-check';
      record.waiting!.checks += 1;
      setTaskWorkStatus(record, 'queued', `time to look for a reply from ${record.waiting!.on}`, now);
    }
    setTaskWorkStatus(record, 'working', `claimed (${pick.reason})`, now);
    record.lease = { token: randomUUID(), claimedAt: now.toISOString(), expiresAt: new Date(now.getTime() + TASK_WORK_LEASE_MS).toISOString() };
    delete record.nextRetryAt;
    if (pick.sweep) {
      const today = localDay(now);
      data.meta.sweepClaims = { date: today, count: (data.meta.sweepClaims.date === today ? data.meta.sweepClaims.count : 0) + 1 };
    }
    // What the batched sort said could be prepared: where a sweep run starts.
    const sweepHint = pick.sweep ? data.sort[pick.taskId]?.why || null : null;
    return { taskId: pick.taskId, reason: pick.reason, record: structuredClone(record), sweepHint };
  });
  if (!claimed) return null;

  const open = byId.get(claimed.taskId)!;
  let brief = null;
  try {
    brief = loadTaskBrief(claimed.taskId, now);
  } catch (error) {
    console.error('Task work claim: brief failed:', error);
  }
  const r = claimed.record;
  return {
    taskId: claimed.taskId,
    listType: open.listType,
    lease: { token: r.lease!.token, expiresAt: r.lease!.expiresAt },
    reason: claimed.reason,
    grant: r.grant,
    sweepHint: claimed.sweepHint,
    task: taskView(open, byId),
    brief,
    items: r.items,
    waiting: r.waiting ?? null,
    failures: r.failures,
    lastError: r.lastError ?? null,
    rules: [...TASK_WORK_RULES, ...[standingRule(r), watchRule(r), followsRule(claimed.taskId, r)].filter((rule): rule is string => !!rule)],
    handedFor: r.handedFor?.text ?? null,
    standing: r.standing ? { to: r.standing.to, subject: r.standing.subject ?? null, left: standingLeft(r) } : null,
    compassForAgents: compassForAgents(),
    mark: TASK_MARK(claimed.taskId),
    api: API_HELP,
  };
}

// ───────────── the run's updates ─────────────

const line = z.string().trim().min(1).max(PROGRESS_LINE_MAX);
const iso = z.string().datetime({ offset: true });
const detail = z.object({
  to: z.string().max(400).optional(), subject: z.string().max(400).optional(),
  body: z.string().max(20000).optional(), channel: z.string().max(100).optional(),
}).strict();
const base = { taskId: z.string().min(1).max(200), token: z.string().min(1) };

export const UpdateSchema = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('attempted'), what: line, itemId: z.string().min(1).optional(), followUp: detail.optional() }),
  z.object({
    ...base, action: z.literal('progress'), did: line,
    next: z.string().trim().max(PROGRESS_LINE_MAX).optional(), waitingOn: z.string().trim().max(PROGRESS_LINE_MAX).optional(),
    itemId: z.string().min(1).optional(),
  }),
  z.object({ ...base, action: z.literal('waiting'), on: line, checkAfter: iso.optional() }),
  z.object({ ...base, action: z.literal('rest'), why: line, lookAgainAfter: iso.optional() }),
  z.object({ ...base, action: z.literal('continue'), why: line.optional() }),
  z.object({ ...base, action: z.literal('ask'), questions: z.array(line).min(1).max(3) }),
  z.object({ ...base, action: z.literal('propose'), approvals: z.array(z.object({ text: line, detail })).min(1).max(6) }),
  z.object({ ...base, action: z.literal('looks-done'), text: line }),
  z.object({ ...base, action: z.literal('retry'), why: line }),
  z.object({ ...base, action: z.literal('release'), why: line.optional() }),
]);
export type TaskWorkUpdate = z.infer<typeof UpdateSchema>;

/** The run is done with the lease: what it looked at is remembered so an unchanged task is not swept again. */
function close(record: TaskWork, now: Date, task: Task | undefined, outcome: boolean): void {
  delete record.lease;
  record.lookedAt = now.toISOString();
  if (task) record.fingerprint = taskFingerprint(task);
  if (outcome) {
    record.failures = 0;
    delete record.lastError;
  }
}

export function updateTaskWork(body: TaskWorkUpdate, now = new Date()) {
  const task = workTask(body.taskId);
  return mutateTaskWork((data) => {
    const record = requireTaskWorkLease(data.records[body.taskId], body.token, now);
    if (record.grant === 'watch' && WATCH_REFUSED.includes(body.action)) {
      throw new TaskWorkError(`Adamya did not hand this task over: a run only looks for the reply and tells him (waiting, ask, looks-done, rest), never \`${body.action}\``, 403);
    }
    const closing = body.action !== 'attempted' && body.action !== 'progress';
    if (closing && record.attempted && body.action !== 'retry' && body.action !== 'release') {
      throw new TaskWorkError('An outward act was attempted and not reported: post progress first (or retry / release)');
    }
    record.updatedAt = now.toISOString();

    switch (body.action) {
      case 'attempted': {
        if (record.attempted) throw new TaskWorkError('Another outward act is still unreported: post its progress first');
        if (body.itemId && body.followUp) throw new TaskWorkError('Send either an approved item or a standing follow-up, not both', 400);
        // No item: a follow-up under his standing permission, which records its own approved item.
        const item = body.followUp ? standingFollowUp(record, body.followUp, now) : approvedItem(record, body.itemId);
        record.attempted = { what: body.what, at: now.toISOString(), itemId: item.id };
        return { record: structuredClone(record), item: structuredClone(item) };
      }
      case 'progress': {
        const ids = [...new Set([body.itemId, record.attempted?.itemId].filter((id): id is string => !!id))];
        const items = ids.map((id) => record.items.find((i) => i.id === id));
        if (body.itemId && (!items[0] || items[0].kind !== 'approval' || items[0].status !== 'approved')) {
          throw new TaskWorkError('itemId must name an approval item Adamya approved');
        }
        const written = recordTaskProgress(body.taskId, { did: body.did, next: body.next, waitingOn: body.waitingOn });
        if (!written) throw new TaskWorkError(`No open task has the id ${body.taskId}`, 404);
        let sent = false;
        for (const item of items) {
          if (item && !item.consumedAt) { item.consumedAt = now.toISOString(); sent = true; }
        }
        // Something just went out: any wait starts over from now.
        if (sent || record.attempted) delete record.waiting;
        delete record.attempted;
        return { record: structuredClone(record), notesMarkdown: written.notesMarkdown };
      }
      case 'waiting':
        close(record, now, task, true);
        // Waiting on Adamya himself is a question for him, not a reply to look for.
        if (waitsOnAdamya(body.on)) {
          waitOnAdamya(record, body.on, now, 'worker');
          break;
        }
        record.waiting = nextWaiting(record, body.on, now, body.checkAfter);
        setTaskWorkStatus(record, 'waiting', `waiting on ${body.on}`, now, 'worker');
        break;
      case 'rest': {
        // A wait set during this run is what the run found out: resting would lose it, and nobody would look for the
        // reply. A wait from before the run is over when the run says there is nothing to do.
        const { waiting } = record;
        if (waiting && record.lease?.waitSet) {
          close(record, now, task, true);
          setTaskWorkStatus(record, 'waiting', `waiting on ${waiting.on}`, now, 'worker');
          break;
        }
        delete record.waiting;
        record.lookAgainAfter = body.lookAgainAfter ?? new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
        close(record, now, task, true);
        setTaskWorkStatus(record, 'resting', body.why, now, 'worker');
        break;
      }
      case 'continue':
        // Back in line behind what Adamya handed over, ready at once.
        record.reason = 'retry';
        record.nextRetryAt = now.toISOString();
        close(record, now, task, true);
        setTaskWorkStatus(record, 'queued', body.why ?? 'another step to take', now, 'worker');
        break;
      case 'ask':
        body.questions.forEach((q) => addItem(record, 'question', q, now));
        close(record, now, task, true);
        setTaskWorkStatus(record, 'needs-you', `asked ${body.questions.length}`, now, 'worker');
        break;
      case 'propose':
        body.approvals.forEach((a) => addItem(record, 'approval', a.text, now, a.detail));
        close(record, now, task, true);
        setTaskWorkStatus(record, 'needs-you', `proposed ${body.approvals.length} to approve`, now, 'worker');
        break;
      case 'looks-done':
        addItem(record, 'done', /^looks done/i.test(body.text) ? body.text : `Looks done: ${body.text}`, now);
        close(record, now, task, true);
        setTaskWorkStatus(record, 'needs-you', 'looks done', now, 'worker');
        break;
      case 'retry':
        close(record, now, task, false);
        if (record.attempted) askWhetherSent(record, now);
        else recordTaskWorkFailure(record, body.why, now, 'worker');
        break;
      case 'release':
        close(record, now, task, false);
        if (record.attempted) askWhetherSent(record, now);
        else {
          // No outcome and no failure: back in line, not straight back into the next claim.
          record.reason = 'retry';
          record.nextRetryAt = new Date(now.getTime() + RELEASE_RETRY_MS).toISOString();
          setTaskWorkStatus(record, 'queued', body.why ?? 'released', now, 'worker');
        }
        break;
    }
    return { record: structuredClone(record) };
  });
}

// ───────────── Adamya's switch and answers ─────────────

export function handTaskWork(asked: string, on: boolean, now = new Date(), from?: { text: string; cardId?: string }) {
  const taskId = workId(asked);
  const task = workTask(taskId);
  if (!task) throw new TaskWorkError(`No open task has the id ${taskId}`, 404);
  return mutateTaskWork((data) => {
    let record = data.records[taskId];
    if (!on) {
      if (!record) record = data.records[taskId] = createTaskWork('off', { reason: 'handed', grant: 'prepare', why: 'Adamya: hands off', now, by: 'adamya' });
      else if (record.status !== 'off') {
        // A run that had started an outward act still gets asked about; it just will not continue.
        if (record.attempted) askWhetherSent(record, now, { keepStatus: true });
        delete record.lease;
        delete record.nextRetryAt;
        // Hands off takes the standing permission with it: handing back starts from asking again.
        delete record.standing;
        setTaskWorkStatus(record, 'off', 'Adamya: hands off', now, 'adamya');
      }
      return structuredClone(record);
    }
    const at = now.toISOString();
    if (!record) {
      record = data.records[taskId] = createTaskWork('queued', { reason: 'handed', grant: 'act-with-approval', why: 'Adamya handed it over', now, by: 'adamya' });
    } else {
      record.grant = 'act-with-approval';
      record.failures = 0;
      delete record.lastError;
      // A run in progress keeps going, and open items still wait for his answers.
      if (record.status === 'off' || record.status === 'resting' || record.status === 'waiting' || record.status === 'queued') {
        record.reason = 'handed';
        delete record.nextRetryAt;
        if (record.status !== 'queued') setTaskWorkStatus(record, 'queued', 'Adamya handed it over', now, 'adamya');
      }
    }
    record.handedAt = at;
    record.updatedAt = at;
    if (from) record.handedFor = { text: from.text, ...(from.cardId ? { cardId: from.cardId } : {}), at };
    return structuredClone(record);
  });
}

/**
 * Undo of an action card's hand-off on a task that already existed. Only a hand-off nothing has come of is taken
 * back (still in line, never looked at, nothing asked); true when it was.
 */
export function unhandFromCard(taskId: string, cardId: string): boolean {
  return mutateTaskWork((data) => {
    const record = data.records[taskId];
    if (!record || record.handedFor?.cardId !== cardId) return false;
    delete record.handedFor;
    const untouched = record.status === 'queued' && record.reason === 'handed' && !record.lookedAt && record.items.length === 0 && !record.waiting;
    if (untouched) delete data.records[taskId];
    return untouched;
  });
}

/** Adamya takes his standing permission for follow-ups back. */
export function revokeStanding(asked: string, now = new Date()) {
  const taskId = workId(asked);
  return mutateTaskWork((data) => {
    const record = data.records[taskId];
    if (!record) throw new TaskWorkError('OpenClaw has no record of that task', 404);
    delete record.standing;
    record.updatedAt = now.toISOString();
    return structuredClone(record);
  });
}

export const AnswerSchema = z.object({
  taskId: z.string().min(1).max(200),
  itemId: z.string().min(1),
  decision: z.enum(['approve', 'decline', 'answer']),
  answer: z.string().trim().max(4000).optional(),
  editedDetail: detail.optional(),
  alsoFollowUps: z.boolean().optional(),
});
export type TaskWorkAnswer = z.infer<typeof AnswerSchema>;

const DECIDED: Record<TaskWorkAnswer['decision'], NeedsYouItem['status']> = { approve: 'approved', decline: 'declined', answer: 'answered' };

export function answerTaskWork(body: TaskWorkAnswer, now = new Date()) {
  const taskId = workId(body.taskId);
  return mutateTaskWork((data) => {
    const record = data.records[taskId];
    const item = record?.items.find((i) => i.id === body.itemId);
    if (!record || !item) throw new TaskWorkError('No such item on that task', 404);
    if (item.status !== 'pending') throw new TaskWorkError('That item was already answered');
    if (body.decision === 'answer' && !body.answer) throw new TaskWorkError('An answer needs its text', 400);
    if (body.editedDetail && (item.kind !== 'approval' || body.decision !== 'approve')) {
      throw new TaskWorkError('Only an approval being approved can carry edited text', 400);
    }
    const at = now.toISOString();
    Object.assign(item, {
      status: DECIDED[body.decision], answeredAt: at,
      ...(body.answer ? { answer: body.answer } : {}), ...(body.editedDetail ? { editedDetail: body.editedDetail } : {}),
    });
    if (body.alsoFollowUps) {
      if (body.decision !== 'approve') throw new TaskWorkError('Follow-ups are allowed together with approving the email', 400);
      grantStanding(record, item, now);
    }
    record.updatedAt = at;
    // His yes to "Looks done" goes through the existing complete flow (the UI stage); here it is only recorded.
    // A step of a job's thread is different: the answer route has already marked that step done at the time it
    // ended, and the thread itself is never completed.
    const completeRequested = item.kind === 'done' && !item.step && body.decision === 'approve';
    const stepDone = item.kind === 'done' && !!item.step && body.decision === 'approve';

    if (pendingItems(record).length === 0 && (['needs-you', 'waiting', 'resting'] as TaskWorkStatus[]).includes(record.status)) {
      // The round: items raised since the task last went to needs-you.
      const since = [...record.history].reverse().find((h) => h.to === 'needs-you')?.at ?? '';
      const round = record.items.filter((i) => i.createdAt >= since);
      // A confirmed "looks done" leaves nothing for the worker: the task is about to be completed.
      const actionable = round.some((i) => i.status === 'answered' || (i.status === 'approved' && i.kind !== 'done'));
      if (actionable) {
        record.reason = 'answered';
        setTaskWorkStatus(record, 'queued', 'Adamya answered', now, 'adamya');
      } else if (record.status === 'needs-you' && record.waiting) {
        // What it waited on before the question still stands: the reply checks carry on.
        setTaskWorkStatus(record, 'waiting', stepDone ? 'Adamya confirmed the step took place' : `still waiting on ${record.waiting.on}`, now, 'adamya');
      } else if (record.status === 'needs-you') {
        record.lookAgainAfter = new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
        const why = stepDone ? 'Adamya confirmed the step took place' : completeRequested ? 'Adamya confirmed it is done' : 'Adamya declined everything';
        setTaskWorkStatus(record, 'resting', why, now, 'adamya');
      }
    }
    return { record: structuredClone(record), item: structuredClone(item), completeRequested };
  });
}

// ───────────── views ─────────────

export function taskWorkView(asked: string, now = new Date()) {
  const taskId = workId(asked);
  const record = readTaskWorkFile().records[taskId] ?? null;
  return { taskId, record, summary: taskWorkSummary(record ?? undefined, now), handed: handedToOpenClaw(record) };
}

export interface SweepView {
  enabled: boolean;
  cap: number;                     // today's cap (2 on the day it was turned on)
  claimsToday: number;
  quietNow: boolean;
  sort: { sorted: number; unsorted: number; prepare: number; nothing: number; ask: number };
}

function sweepView(data: TaskWorkFile, refs: TaskWorkRef[], now: Date): SweepView {
  return {
    enabled: effectiveMeta(data).sweepEnabled && !taskWorkDisabled(),
    cap: sweepCapToday(data.meta, now),
    claimsToday: sweepClaimsToday(data.meta, now),
    quietNow: quietHours(now),
    sort: sortCounts(data.records, refs, data.sort, now),
  };
}

const WAITING_LIMIT = 20;
const COULD_ASK_LIMIT = 30;

export function taskWorkOverview(now = new Date()) {
  const data = readTaskWorkFile();
  const { records } = data;
  const { refs, byId } = openTasks();
  const counts: Record<TaskWorkStatus, number> & { pendingItems: number } = {
    queued: 0, working: 0, waiting: 0, 'needs-you': 0, resting: 0, off: 0, pendingItems: 0,
  };
  const needsYou: { taskId: string; taskText: string; listType: ListType; items: NeedsYouItem[] }[] = [];
  const waiting: { taskId: string; taskText: string; listType: ListType; on: string; since: string; checkAfter: string }[] = [];
  let working: { taskId: string; taskText: string; since: string } | null = null;
  const carded = cardedTaskIds();
  for (const [taskId, record] of Object.entries(records)) {
    const open = byId.get(taskId);
    if (!open) continue;
    counts[record.status] += 1;
    // A "looks done" card on the task (tasks/late-check/card.ts) already asks what the worker's own "looks done" asks.
    const items = pendingItems(record).filter((item) => item.kind !== 'done' || !!item.step || !carded.has(taskId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    counts.pendingItems += items.length;
    if (items.length) needsYou.push({ taskId, taskText: open.task.text, listType: open.listType, items });
    if (record.status === 'waiting' && record.waiting) {
      const { on, since, checkAfter } = record.waiting;
      waiting.push({ taskId, taskText: open.task.text, listType: open.listType, on, since, checkAfter });
    }
    if (leaseLive(record, now)) working = { taskId, taskText: open.task.text, since: record.lease!.claimedAt };
  }
  needsYou.sort((a, b) => a.items[0].createdAt.localeCompare(b.items[0].createdAt));
  waiting.sort((a, b) => a.checkAfter.localeCompare(b.checkAfter));
  // Tasks the sort said one answer would unlock: a quiet list, Current queue first. Never items of their own.
  const couldAsk = sweepOrder(sortDomain(records, refs), now)
    .filter((ref) => sortVerdict(data.sort[ref.taskId], ref.fingerprint, now) === 'ask')
    .slice(0, COULD_ASK_LIMIT)
    .map((ref) => {
      const open = byId.get(ref.taskId)!;
      const entry = data.sort[ref.taskId];
      return { taskId: ref.taskId, taskText: open.task.text, listType: open.listType, q: entry.q ?? '', why: entry.why };
    });
  return { needsYou, working, counts, sweep: sweepView(data, refs, now), waiting: waiting.slice(0, WAITING_LIMIT), couldAsk };
}

// ───────────── the sweep switch ─────────────

/**
 * Adamya turns the sweep on or off. Turning it on from off makes today its first day (a cap of 2). Turning it off
 * stops new sweep claims and sorting; records are never touched.
 */
export function setSweepEnabled(enabled: boolean, now = new Date()): SweepView {
  const data = mutateTaskWork((d) => {
    if (enabled && !d.meta.sweepEnabled) d.meta.sweepFirstDay = localDay(now);
    d.meta.sweepEnabled = enabled;
    return structuredClone(d);
  });
  return sweepView(data, openTasks().refs, now);
}

// ───────────── chats, and the five-minute reconcile ─────────────

/**
 * A chat recorded progress with "Waiting on": the task is watched for the reply like the worker's own sends. An
 * empty waitingOn stops the wait. Left alone while a run is working on it (the run reports through its update)
 * and when Adamya said hands off.
 */
export function noteChatProgress(asked: string, waitingOn: string | undefined, now = new Date(), partDone = false, step?: string): void {
  if (waitingOn === undefined) return;
  const taskId = workId(asked);
  const task = workTask(taskId);
  if (!task) return;
  const on = waitingOn.trim();
  const at = now.toISOString();
  const existing = readTaskWorkFile().records[taskId];
  if (existing?.status === 'off' || existing?.status === 'working' || (!on && existing?.status !== 'waiting')) return;
  mutateTaskWork((data) => {
    let record = data.records[taskId];
    if (record?.status === 'off' || record?.status === 'working') return;
    if (on && waitsOnAdamya(on)) {
      // Waiting on Adamya himself: nobody outside to look for a reply from, so he is asked instead.
      if (!record) {
        record = data.records[taskId] = createTaskWork('needs-you', { reason: 'handed', grant: 'act-with-approval', why: `a chat said it waits on Adamya`, now });
        record.handedAt = at;
      }
      waitOnAdamya(record, on, now);
      record.fingerprint = taskFingerprint(task);
      return;
    }
    if (!on) {
      if (record?.status !== 'waiting') return;
      delete record.waiting;
      record.lookAgainAfter = new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
      record.fingerprint = taskFingerprint(task);
      setTaskWorkStatus(record, 'resting', 'a chat said it no longer waits', now);
      return;
    }
    if (!record) {
      record = data.records[taskId] = createTaskWork('waiting', { reason: 'handed', grant: 'act-with-approval', why: `a chat said it waits on ${on}`, now });
      record.handedAt = at;
    } else if (record.status === 'needs-you' && pendingItems(record).length > 0) {
      // A question for him is open (a step took place?): it stays. The wait is kept beside it, so once he has
      // answered the reply checks carry on (answerTaskWork).
    } else if (record.status !== 'waiting') {
      setTaskWorkStatus(record, 'waiting', `a chat said it waits on ${on}`, now);
    }
    // A new party starts the clock now (a chat records this right after sending). The same party said again keeps
    // its clock, its checks and what was said of it before (nextWaiting).
    // partDone: the chat said his part is finished, so only this wait is left and the task shows as waiting.
    // step: on a job's thread, the step it was said from. Said once, both hold while the wait is on the same party.
    const next = nextWaiting(record, on, now);
    const doneStep = partDone ? step : next.step;
    record.waiting = {
      on: next.on, since: next.since, checks: next.checks, checkAfter: next.checkAfter,
      ...(partDone || next.partDone ? { partDone: true } : {}), ...(doneStep ? { step: doneStep } : {}),
    };
    record.fingerprint = taskFingerprint(task);
    record.updatedAt = at;
  });
}

/**
 * A chat said one step of a job took place, or its booked time passed (`passed`, jobs/thread/took-place.ts). Nothing is
 * completed: the thread asks Adamya, and his yes marks that step's task done at the time it ended (the answer route).
 * One question per step; said again, its time is updated. `booked`: when the step's booked time ends, if it has one.
 */
export function proposeStepDone(
  threadId: string,
  step: { taskId: string; text: string; completedAt: string; next?: JobNextStep; waitingOn?: string; booked?: string },
  now = new Date(),
  passed = false,
): NeedsYouItem | null {
  const why = passed ? 'the time of a step passed' : 'a chat said a step took place';
  if (!workTask(threadId)) return null;
  return mutateTaskWork((data) => {
    let record = data.records[threadId];
    if (record?.status === 'off') return null;
    if (!record) {
      // Nobody handed the job over when only its time passed: then a run may look and prepare, no more.
      record = data.records[threadId] = createTaskWork('needs-you', { reason: passed ? 'what-follows' : 'handed', grant: passed ? 'prepare' : 'act-with-approval', why, now });
      if (!passed) record.handedAt = now.toISOString();
    }
    const said = record.items.find((item) => item.status === 'pending' && item.step?.taskId === step.taskId);
    const item = said ?? addItem(record, 'done', step.text, now);
    item.text = step.text;
    item.step = { taskId: step.taskId, completedAt: step.completedAt, ...(step.next ? { next: step.next } : {}), ...(step.waitingOn ? { waitingOn: step.waitingOn } : {}) };
    record.stepsAsked = { ...record.stepsAsked, [step.taskId]: step.booked ?? '' };
    // A run in progress keeps its lease, and a job in line for one keeps its place when only a time passed: the
    // question waits beside it.
    if (record.status !== 'needs-you' && record.status !== 'working' && !(passed && record.status === 'queued')) setTaskWorkStatus(record, 'needs-you', why, now);
    record.updatedAt = now.toISOString();
    return structuredClone(item);
  });
}

/**
 * A step of a job was settled without his yes (there was proof it is finished): the open "did it take place?"
 * question about it goes, except `keep` (the one he is answering now, which answerTaskWork settles). With nothing
 * else left for him, the record goes back to what it was beside the question: its wait, else resting.
 */
export function settleStepQuestions(recordId: string, taskId: string, why: string, now = new Date(), keep?: string): boolean {
  const asks = (item: NeedsYouItem) => item.status === 'pending' && item.kind === 'done' && item.step?.taskId === taskId && item.id !== keep;
  if (!readTaskWorkFile().records[recordId]?.items.some(asks)) return false;
  return mutateTaskWork((data) => {
    const record = data.records[recordId];
    if (!record?.items.some(asks)) return false;
    record.items = record.items.filter((item) => !asks(item));
    record.updatedAt = now.toISOString();
    if (record.status === 'needs-you' && pendingItems(record).length === 0) {
      if (record.waiting) setTaskWorkStatus(record, 'waiting', why, now);
      else {
        record.lookAgainAfter = new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
        setTaskWorkStatus(record, 'resting', why, now);
      }
    }
    return true;
  });
}

// ───────────── the wait a finished step leaves (tasks/steps/finish.ts) ─────────────

/** What a record says of a wait, kept with a move so its Undo can put it back. 'none': there was no record. */
export interface WaitKept { status: TaskWorkStatus | 'none'; waiting?: TaskWork['waiting'] }

export function waitNow(recordId: string): WaitKept {
  const record = readTaskWorkFile().records[recordId];
  return { status: record?.status ?? 'none', ...(record?.waiting ? { waiting: record.waiting } : {}) };
}

/** Why a record cannot keep a wait: it is on Adamya, he said hands off, or there is no open work to keep it on. */
export type WaitRefusal = 'his' | 'off' | 'closed';
const WAIT_REFUSED: Record<WaitRefusal, string> = {
  his: '"waitingOn" is only for someone outside. What waits on Adamya himself goes in "next".',
  off: 'Adamya took this back from OpenClaw ("hands off"), so no wait is kept on it. Send it again without "waitingOn".',
  closed: 'There is no open work left to keep that wait on. Send it again without "waitingOn".',
};
export function waitRefusal(recordId: string, on: string): WaitRefusal | null {
  if (waitsOnAdamya(on)) return 'his';
  if (waitNow(recordId).status === 'off') return 'off';
  return workTask(recordId) ? null : 'closed';
}
/** The same in words OpenClaw can act on; null when the wait can be kept. */
export function waitProblem(recordId: string, on: string): string | null {
  const refusal = waitRefusal(recordId, on);
  return refusal && WAIT_REFUSED[refusal];
}

/** What follows a finished step is a wait: the reply is looked for, as with a chat's "Waiting on". */
export function setWait(recordId: string, on: string, now: Date, partDone: boolean): void {
  noteChatProgress(recordId, on, now, partDone);
  if (waitNow(recordId).status !== 'working') return;
  // A run is on it and reports its own outcome: the wait stands beside the run until then, and after it.
  mutateTaskWork((data) => {
    const record = data.records[recordId];
    if (!record) return;
    record.waiting = { ...nextWaiting(record, on, now), ...(partDone ? { partDone: true } : {}) };
    if (record.lease) record.lease.waitSet = true;
  });
}

/**
 * A step of a job is finished and nobody said what follows it: a run finds out (the claim tells it how,
 * jobs/thread/finished.ts). A job already in line is not put there again; it is told all the same.
 */
export function queueWhatFollows(threadId: string, why: string, now = new Date()): void {
  if (!workTask(threadId)) return;
  mutateTaskWork((data) => {
    const record = data.records[threadId];
    if (record?.status === 'off' || record?.status === 'queued' || record?.status === 'working') return;
    // Nobody handed the job over, so without a record it may only look and prepare.
    if (!record) { data.records[threadId] = createTaskWork('queued', { reason: 'what-follows', grant: 'prepare', why, now }); return; }
    record.reason = 'what-follows';
    delete record.nextRetryAt;
    setTaskWorkStatus(record, 'queued', why, now);
  });
}

/** The wait is over; an open question or a run keeps the record's status. */
export function endWait(recordId: string, why: string, now: Date): void {
  if (!waitNow(recordId).waiting) return;
  mutateTaskWork((data) => {
    const record = data.records[recordId];
    if (!record) return;
    delete record.waiting;
    record.updatedAt = now.toISOString();
    if (record.status !== 'waiting') return;
    record.lookAgainAfter = new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
    setTaskWorkStatus(record, 'resting', why, now);
  });
}

/**
 * A job whose next step now has a date: "his part is done" was said of the step just finished, so it no longer covers
 * every step of the job, or the new one would show as waiting and not at its own date.
 */
export function confineWait(recordId: string, stepId: string): void {
  const { waiting } = waitNow(recordId);
  if (!waiting?.partDone || waiting.step) return;
  mutateTaskWork((data) => { const kept = data.records[recordId]?.waiting; if (kept) kept.step = stepId; });
}

/**
 * Undo: the wait that stood before a move stands again. `set` is the wait the move set, if it set one; a wait that
 * came after the move, or an answer to the move's own, is newer than what Undo knows and is left alone.
 */
export function putWaitBack(recordId: string, was: WaitKept, set: string | undefined, now: Date): void {
  const { waiting } = waitNow(recordId);
  if (waiting ? waiting.on !== was.waiting?.on && waiting.on !== set : set !== undefined) return;
  const task = workTask(recordId);
  mutateTaskWork((data) => {
    let record = data.records[recordId];
    if (record?.status === 'off') return;
    if (was.waiting) {
      if (!record) {
        // The finished task's record was forgotten with it, and the task is open again.
        record = data.records[recordId] = createTaskWork('waiting', { reason: 'handed', grant: 'act-with-approval', why: 'a move was taken back', now });
        if (task) record.fingerprint = taskFingerprint(task);
      }
      record.waiting = was.waiting;
      if (was.status === 'waiting' && record.status === 'resting') setTaskWorkStatus(record, 'waiting', 'a move was taken back', now);
    } else if (record) {
      delete record.waiting;
      if (record.status === 'waiting') {
        if (was.status === 'none') { delete data.records[recordId]; return; }
        setTaskWorkStatus(record, was.status === 'queued' ? 'queued' : 'resting', 'a move was taken back', now);
      }
    } else return;
    record.updatedAt = now.toISOString();
  });
}

/**
 * OpenClaw's record of a task about to be completed, for its Undo: the reconcile forgets a record once its task is
 * closed. `answered`: the employer's email ends the wait, so a record that only waits is not kept.
 */
export function workKept(recordId: string, answered: boolean): TaskWork | undefined {
  const record = readTaskWorkFile().records[recordId];
  return record && !(answered && record.status === 'waiting') ? structuredClone(record) : undefined;
}

/** Undo: the record of a reopened task stands again (hands off, a draft to approve), unless it has one now. */
export function putWorkBack(recordId: string, was: TaskWork, now: Date): void {
  mutateTaskWork((data) => {
    if (data.records[recordId]) return;
    const record = data.records[recordId] = structuredClone(was);
    // The run that was on it is over: it may not report any more, so its lease does not come back.
    delete record.lease;
    if (record.attempted) askWhetherSent(record, now, { keepStatus: record.status === 'off' });
    else if (record.status === 'working') setTaskWorkStatus(record, 'queued', 'a move was taken back', now);
    record.updatedAt = now.toISOString();
  });
}

/** The employer wrote to a job that was waiting on them: the wait is over. True when one was cleared. */
export function clearThreadWait(threadId: string, why: string, now = new Date()): boolean {
  if (readTaskWorkFile().records[threadId]?.status !== 'waiting') return false;
  return mutateTaskWork((data) => {
    const record = data.records[threadId];
    if (record?.status !== 'waiting') return false;
    delete record.waiting;
    record.lookAgainAfter = new Date(now.getTime() + TASK_WORK_REST_MS).toISOString();
    setTaskWorkStatus(record, 'resting', why, now);
    record.updatedAt = now.toISOString();
    return true;
  });
}

/**
 * Open tasks whose notes say "Waiting on: …" and that the task worker has no record of: a line written by hand, by
 * the CLI, by a merge, or before the task worker existed. Only /api/tasks/progress schedules reply checks, so these
 * would never be looked at again.
 */
function unwatchedWaits(records: Record<string, TaskWork>): { taskId: string; on: string }[] {
  return openTaskRefs().flatMap(({ task }) => {
    const on = parseProgress(task.notesMarkdown).waitingOn?.trim();
    // A wait on Adamya himself is his own note: there is no reply to look for.
    return on && !records[workId(task.id)] && !waitsOnAdamya(on) ? [{ taskId: task.id, on }] : [];
  });
}

/**
 * A wait written in his notes that no record watches: its reply is looked for, and nothing else. He did not hand the
 * task over, so the record is watch-only (no draft, no email proposed, no line written into his notes), and the wait
 * keeps the day his notes give ("(since Nov 13)"), else it starts now.
 */
function watchWrittenWait(taskId: string, said: string, now: Date): void {
  const task = workTask(taskId);
  const on = withoutSince(said) || said;
  if (!task) return;
  mutateTaskWork((data) => {
    if (data.records[taskId]) return;
    const record = data.records[taskId] = createTaskWork('waiting', { reason: 'reply-check', grant: 'watch', why: `its notes say it waits on ${on}`, now });
    const since = sinceWritten(said, now) ?? now.toISOString();
    const checkAfter = new Date(Math.max(Date.parse(replyCheckAfter(since, 0)), now.getTime() + 3600_000)).toISOString();
    record.waiting = { on, since, checks: 0, checkAfter };
    record.fingerprint = taskFingerprint(task);
  });
}

/**
 * Recovers runs whose lease ran out, asks after long silences, turns waits on Adamya into questions, and forgets
 * tasks that are no longer open (their records and sort verdicts). An open task whose notes say it waits on someone
 * and that has no record gets its reply looked for (watchWrittenWait).
 */
export function reconcileTaskWork(now = new Date()): { changed: boolean; pruned: string[] } {
  for (const { taskId, on } of unwatchedWaits(readTaskWorkFile().records)) watchWrittenWait(taskId, on, now);
  const open = new Set([...openTaskRefs(), ...liveJobRefs()].map((r) => r.task.id));
  // A record with a live lease stays until its run reports, so the browser stays marked as taken.
  const gone = (records: Record<string, TaskWork>) => Object.keys(records).filter((id) => !open.has(id) && !leaseLive(records[id], now));
  const goneSorts = (d: Pick<TaskWorkFile, 'sort' | 'sortFailures'>) =>
    [...new Set([...Object.keys(d.sort), ...Object.keys(d.sortFailures)])].filter((id) => !open.has(id));
  const file = readTaskWorkFile();
  const probe = structuredClone(file.records);
  if (!settle(probe, now) && gone(probe).length === 0 && goneSorts(file).length === 0) return { changed: false, pruned: [] };
  return mutateTaskWork((data) => {
    settle(data.records, now);
    const pruned = gone(data.records);
    for (const id of pruned) delete data.records[id];
    for (const id of goneSorts(data)) {
      delete data.sort[id];
      delete data.sortFailures[id];
    }
    return { changed: true, pruned };
  });
}
