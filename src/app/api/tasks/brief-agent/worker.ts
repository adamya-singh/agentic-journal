// The background worker that asks OpenClaw to fill in Horizon briefs. One fill at a time (OpenClaw's
// browser is shared), holds first, then tasks due in the next two weeks, then undated ones, then the head of
// the far side. A task is filled again when it changes, after a few days, or when Adamya presses Refresh. Any
// other open task is filled when he opens it, ahead of the queue.
// Each pass, and after each fill, two open tasks that the stored fills show to be one piece of work are folded
// into one (lib/task-same-work.ts), at most one fold a pass.
import {
  buildBriefAgentPrompt,
  fillFingerprint,
  queueFills,
  validateAgentReply,
  BRIEF_PROMPT_VERSION,
  RUNNING_TIMEOUT_MS,
} from '@/lib/brief-agent';
import { randomUUID } from 'node:crypto';
import { iconForKind } from '@/lib/shapes/hook';
import { extractJsonObject, localDateIso } from '@/lib/done-at';
import { isOpenClawCliAvailable } from '@/lib/openclaw-cron';
import { jobBrowserBusy } from '../../jobs/application-store-utils';
import { taskWorkLeaseLive } from '../work/store';
import { runOpenClawAgentTurn } from '@/lib/openclaw-agent';
import { loadHorizon } from '../horizon/load';
import { loadFarSide } from '../far/rank';
import { HEAD_SIZE } from '@/lib/far-side/rank';
import { loadRuleBrief, openTaskRefs } from '../brief/build';
import { nextWorkRecord, workHash } from '@/lib/hook-work';
import type { WorkBlock } from '@/lib/shapes/work';
import { mutateHookWorkRecords, readHookWorkRecords } from '../hook-work/store';
import { adoptedListingOf, readThreads } from '../../jobs/thread/store';
import { mutateAgentRecords, readAgentRecord, readAgentRecords, type StoredAgentRecord } from './store';
import { readHookWorkRecord } from '../hook-work/store';
import { readBlocks } from '@/lib/hook-work';
import { findSameWork, pickStaying, sameWork, sameWorkNote, type SameWorkCandidate } from '@/lib/task-same-work';
import { splitProgress, type MergeRecord } from '@/lib/task-merge';
import { readChatThreads } from '../brief-chat/store';
import { readPastedTabs } from '../workspace-tabs/store';
import { keptApart, readMergeFile } from '../merge/store';

const HORIZON_DAYS = 14;
const SCHEDULE_THROTTLE_MS = 5 * 60_000;
const BROWSER_BUSY_RETRY_MS = 3 * 60_000;

/** OpenClaw's browser is in use by a job-application run or a task-worker run: a fill waits for it. */
const browserBusy = () => jobBrowserBusy() || taskWorkLeaseLive();

const STATE = Symbol.for('agentic-journal.brief-agent-worker');
type WorkerState = { running: boolean; lastScheduleAt: number; wake: ReturnType<typeof setTimeout> | null; folding?: boolean };
function state(): WorkerState {
  const g = globalThis as { [STATE]?: WorkerState };
  g[STATE] ??= { running: false, lastScheduleAt: 0, wake: null };
  return g[STATE];
}

export function briefAgentDisabled(): boolean {
  return process.env.BRIEF_AGENT_DISABLED === '1';
}

/** The head of the far side, best payoff first: what its page shows nearest the sun. */
function farHeadIds(now: Date): string[] {
  try {
    return loadFarSide(now).tasks.slice(0, HEAD_SIZE).map((task) => task.id);
  } catch (error) {
    // The dated tasks are still filled when the far side cannot be read.
    console.error('Brief fill scheduling: the far side could not be read:', error);
    return [];
  }
}

/** Task ids filled in the background, in the order to fill them. */
export function candidateTaskIds(now = new Date()): string[] {
  const data = loadHorizon();
  const soon = data.items.filter((i) => i.hours <= HORIZON_DAYS * 24).sort((a, b) => a.hours - b.hours);
  return [...new Set([...data.holds.map((h) => h.id), ...soon.map((i) => i.id), ...data.undated.map((u) => u.id), ...farHeadIds(now)])];
}

/**
 * Queues every candidate that needs a (new) fill, forgets tasks that are no longer open, and starts the
 * worker. Cheap enough to call on every Horizon load; throttled unless `force` names a task to refresh or
 * `opened` names the task he has just opened (lib/brief-agent.ts, queueFills).
 */
export function scheduleBriefFills(opts: { force?: string; opened?: string } = {}): void {
  if (briefAgentDisabled()) return;
  const s = state();
  const now = new Date();
  if (!opts.force && !opts.opened && now.getTime() - s.lastScheduleAt < SCHEDULE_THROTTLE_MS) return;
  s.lastScheduleAt = now.getTime();

  try {
    const open = new Map(openTaskRefs().map((r) => [r.task.id, r.task]));
    const ids = candidateTaskIds(now);
    // A change to where a task stands (a job step's thread progress) or to the work in its workspace has it filled
    // again, as an edit to the task does.
    const progress = stepProgress();
    const workAt = new Map(Object.values(readHookWorkRecords()).filter((work) => work.body !== null).map((work) => [work.taskId, work.updatedAt]));
    mutateAgentRecords((records) => {
      for (const id of Object.keys(records)) {
        if (open.has(id)) continue;
        keepStepWork(id, records[id]);
        delete records[id];
      }
      queueFills(records, { open, background: ids, force: opts.force, opened: opts.opened, now, progress, workAt });
    });
  } catch (error) {
    console.error('Brief fill scheduling failed:', error);
    return;
  }
  void runWorker();
}

/** The progress of each adopted job thread, by the task id of each of its steps. */
export function stepProgress(threads = readThreads()): Map<string, string> {
  const out = new Map<string, string>();
  for (const record of Object.values(threads)) {
    if (!record.adoptedAt || !record.progress?.trim()) continue;
    for (const step of record.steps ?? []) out.set(step, record.progress);
  }
  return out;
}

function nextQueued(records: Record<string, StoredAgentRecord>, now: Date): StoredAgentRecord | null {
  // A fill that was running when the server restarted never finishes; let it run again.
  for (const r of Object.values(records)) {
    if (r.status === 'running' && now.getTime() - Date.parse(r.startedAt ?? r.queuedAt) > RUNNING_TIMEOUT_MS) r.status = 'queued';
  }
  return Object.values(records).filter((r) => r.status === 'queued').sort((a, b) => a.rank - b.rank)[0] ?? null;
}

async function runWorker(): Promise<void> {
  const s = state();
  if (s.running) return;
  s.running = true;
  try {
    // Tasks already one piece of work by their stored fills are folded first; at most one fold a pass.
    let folded = (await foldSameWork()) !== null;
    if (!isOpenClawCliAvailable()) {
      // Nothing here can run a fill. Left queued, a brief said "OpenClaw is looking" for good and
      // its card polled every 8 s; failed, it says why and is queued again once an hour.
      const finishedAt = new Date().toISOString();
      mutateAgentRecords((records) => {
        for (const r of Object.values(records)) {
          if (r.status === 'queued') Object.assign(r, { status: 'failed', finishedAt, error: 'OpenClaw isn’t available on this machine.' });
        }
      });
      return;
    }
    for (;;) {
      const now = new Date();
      const record = mutateAgentRecords((records) => nextQueued(records, now));
      if (!record) return;
      if (browserBusy()) {
        if (s.wake) clearTimeout(s.wake);
        s.wake = setTimeout(() => { s.wake = null; void runWorker(); }, BROWSER_BUSY_RETRY_MS);
        s.wake.unref?.();
        return;
      }
      await fillOne(record.taskId);
      if (!folded) folded = (await foldSameWork({ only: record.taskId })) !== null;
    }
  } finally {
    s.running = false;
  }
}

/** How much of his own work a task holds: his version of its work, what he wrote in its chats, the pages he
 *  added to it, the lines of its Progress log. Which of two folded tasks stays is decided by it. */
function hisWork(task: { id: string; notesMarkdown?: string }): number {
  const own = readHookWorkRecord(task.id);
  const blocks = own?.by === 'you' ? (readBlocks(own.body)?.length ?? 0) : 0;
  const said = readChatThreads(task.id).reduce((n, thread) => n + thread.messages.filter((m) => m.role === 'you' && !m.from).length, 0);
  return blocks + said + readPastedTabs(task.id).length + splitProgress(task.notesMarkdown).progress.length;
}

/**
 * Folds two open tasks that are one piece of work into one, with the merge he uses himself (app/api/tasks/merge):
 * the rule part at once, OpenClaw's combining after, a merge he can take back from the merged task. Only tasks
 * with a stored fill are read; `only` limits it to pairs with that task (its fill was just stored). Never a pair
 * he took apart, never while OpenClaw is in the middle of either (the merge waits then), never when the worker is
 * switched off, and at most one fold a call. The merge made, or null.
 */
export async function foldSameWork(opts: { only?: string; now?: Date } = {}): Promise<MergeRecord | null> {
  if (briefAgentDisabled()) return null;
  const s = state();
  if (s.folding) return null;
  s.folding = true;
  try {
    const now = opts.now ?? new Date();
    const refs = openTaskRefs();
    const records = readAgentRecords();
    if (opts.only && !records[opts.only]?.layer) return null;
    const threads = readThreads();
    const candidates: SameWorkCandidate[] = refs
      .filter((ref) => records[ref.task.id]?.layer)
      .map((ref) => ({ task: { ...ref.task, listType: ref.listType }, layer: records[ref.task.id]!.layer, excluded: adoptedListingOf(ref.task.id, threads) !== null }));
    const merges = readMergeFile();
    const found = findSameWork(candidates, { only: opts.only, apart: (a, b) => keptApart(a, b, merges) });
    if (!found) return null;
    const position = new Map(refs.map((ref, index) => [ref.task.id, index]));
    const side = (c: SameWorkCandidate) => ({ c, work: hisWork(c.task), position: position.get(c.task.id) ?? 0 });
    const { into, from } = pickStaying(side(found.a), side(found.b));
    // The step as the task that stays says it.
    const shared = sameWork(into.c, from.c) ?? found.shared;
    const note = sameWorkNote(into.c.task, from.c.task, shared);
    // Imported here: the merge itself schedules fills through this module.
    const { MergeError, mergeTasks } = await import('../merge/merge');
    try {
      const { record } = await mergeTasks(from.c.task.id, into.c.task.id, note, now, { step: shared.text, href: shared.href });
      console.log(`brief worker: folded “${from.c.task.text}” into “${into.c.task.text}” (both: ${shared.href})`);
      return record;
    } catch (error) {
      if (error instanceof MergeError) console.warn(`brief worker: “${from.c.task.text}” and “${into.c.task.text}” are one piece of work, not folded yet: ${error.message}`);
      else console.error('brief worker: a fold failed:', error);
      return null;
    }
  } catch (error) {
    console.error('brief worker: looking for tasks that are one piece of work failed:', error);
    return null;
  } finally {
    s.folding = false;
  }
}

/**
 * A step of a job's thread stays a tab of that thread after it is done, but its brief (which held the work
 * OpenClaw wrote for it) goes with the task. So before the brief is dropped, that work is written to the step's
 * own work record, unless he already has a version of his own there.
 */
function keepStepWork(taskId: string, record: { layer?: { hook?: { work?: { blocks: WorkBlock[] } | null } | null } | null } | undefined): void {
  const blocks = record?.layer?.hook?.work?.blocks;
  if (!blocks?.length || !adoptedListingOf(taskId)) return;
  try {
    mutateHookWorkRecords((works) => {
      if (works[taskId]?.body) return;
      works[taskId] = nextWorkRecord(works[taskId], { taskId, blocks, baseHash: workHash(blocks), by: 'openclaw' }, new Date());
    });
  } catch (error) {
    console.error('Brief agent: a finished step’s work could not be kept:', error);
  }
}

async function fillOne(taskId: string): Promise<void> {
  const now = new Date();
  const refs = openTaskRefs();
  const ref = refs.find((r) => r.task.id === taskId);
  const brief = ref ? loadRuleBrief(taskId, now, refs) : null;
  if (!ref || !brief) {
    mutateAgentRecords((records) => { keepStepWork(taskId, records[taskId]); delete records[taskId]; });
    return;
  }
  const runId = randomUUID();
  mutateAgentRecords((records) => {
    const r = records[taskId];
    if (r) Object.assign(r, { status: 'running', startedAt: now.toISOString(), error: null, runId });
  });
  // What this fill reads, so its layer says what it was made from.
  const jobProgress = stepProgress().get(taskId) ?? null;
  const madeOf = { fingerprint: fillFingerprint(ref.task, jobProgress), at: now.toISOString() };

  const others = refs
    .filter((r) => r.task.id !== taskId)
    .map((r) => ({ id: r.task.id, text: r.task.text, due: r.task.dueDate ?? null }));
  const message = buildBriefAgentPrompt({
    brief, task: ref.task, otherTasks: others, now,
    previousHook: readAgentRecord(taskId)?.layer?.hook ?? null,
    userWork: readHookWorkRecord(taskId)?.body ?? null,
    jobProgress,
  });

  let outcome: { layer: NonNullable<StoredAgentRecord['layer']> } | { error: string };
  try {
    const reply = await runOpenClawAgentTurn({
      message,
      sessionKey: `agent:main:cron:journal-brief-${taskId}-${now.getTime()}`,
      timeoutMs: 12 * 60_000,
    });
    const checked = validateAgentReply(extractJsonObject(reply), {
      taskId,
      openTaskIds: new Set(refs.map((r) => r.task.id)),
      today: localDateIso(new Date()),
      icon: iconForKind(brief.kind),
    });
    if (checked.ok) {
      if (checked.problems.length > 0) console.warn(`brief fill ${taskId}: hook problems:`, checked.problems.join('; '));
      outcome = { layer: checked.layer };
    }
    else {
      console.warn(`brief fill ${taskId}: unusable reply (${checked.error}):`, reply.slice(0, 500));
      outcome = { error: 'OpenClaw’s answer couldn’t be read.' };
    }
  } catch (error) {
    console.error(`brief fill ${taskId}: OpenClaw turn failed:`, error);
    outcome = { error: 'OpenClaw couldn’t be reached.' };
  }

  const finishedAt = new Date().toISOString();
  mutateAgentRecords((records) => {
    const r = records[taskId];
    // Forgotten, re-queued or taken over by a later run meanwhile: this outcome is stale.
    if (!r || r.status !== 'running' || r.runId !== runId) return;
    delete r.runId;
    if ('layer' in outcome) {
      // Actions are numbered per fill; a new fill starts with none done.
      Object.assign(r, { status: 'done', finishedAt, error: null, failures: 0, layer: outcome.layer, doneActions: [], promptVersion: BRIEF_PROMPT_VERSION, layerOf: madeOf });
    } else {
      Object.assign(r, { status: 'failed', finishedAt, error: outcome.error, failures: r.failures + 1 });
    }
  });
}
