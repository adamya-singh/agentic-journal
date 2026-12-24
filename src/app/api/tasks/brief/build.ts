import * as fs from 'fs';
import { timelinesFor } from '../project/load';
import { experimentBrief, experimentRef } from '@/lib/experiments/brief';
import { learnBrief, learnRef } from '@/lib/learn/brief';
import * as path from 'path';
import type { Task } from '@/lib/types';
import { journalDataDir } from '@/lib/backend-data';
import { withoutEmailText } from '@/lib/employer-email-notes';
import { buildTaskBrief, type BriefTaskRef, type JournalTaskEntry, type TaskBrief } from '@/lib/task-brief';
import { fillFingerprint, layerOrigin, mergeAgentLayer, type AgentRecord } from '@/lib/brief-agent';
import { readBlocks, type HookWorkRecord } from '@/lib/hook-work';
import { parseProgress } from '@/lib/task-progress';
import { withFreshNext } from '@/lib/task-standing';
import { readHookWorkRecords } from '../hook-work/store';
import { readCompletedTaskIndex, readGeneralTasks } from '../today/today-store-utils';
import { readJobListings } from '../../jobs/job-store-utils';
import { readJobApplicationsStore } from '../../jobs/application-store-utils';
import { readAgentRecord, readAgentRecords } from '../brief-agent/store';
import { postingGuessOf } from '../../jobs/posting-guess';
import { jobBrief, jobRef } from '../../jobs/thread/brief';
import { adoptedListingOf, readThreads, type ThreadRecord } from '../../jobs/thread/store';
import { getCompletedTaskFromIndex } from '../today/today-store-utils';
import { waitingOnlyIds } from '../work/part-done';
import { readMerges } from '../merge/store';
import { RULE_FOLD_UNDO_MS, type MergeRecord } from '@/lib/task-merge';
import { readKeptOutReasons } from '../../capture/capture-priority-store-utils';
import { readCurrentTaskIds } from '../current/current-store-utils';

const JOURNAL_WINDOW_DAYS = 45;

function flatten(tasks: Task[]): Task[] {
  const out: Task[] = [];
  const walk = (list: Task[]) => list.forEach((t) => { out.push(t); if (t.childTasks?.length) walk(t.childTasks); });
  walk(tasks);
  return out;
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Every planned or logged journal slot that points at a wanted task, a few weeks either side of today, by task.
// One pass over the day files however many tasks are wanted.
function journalEntriesByTask(wanted: (taskId: string) => boolean, now: Date): Map<string, JournalTaskEntry[]> {
  const out = new Map<string, JournalTaskEntry[]>();
  const dir = journalDataDir();
  if (!fs.existsSync(dir)) return out;
  const lo = ymd(new Date(now.getTime() - JOURNAL_WINDOW_DAYS * 864e5));
  const hi = ymd(new Date(now.getTime() + JOURNAL_WINDOW_DAYS * 864e5));
  for (const file of fs.readdirSync(dir)) {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(file);
    if (!m || m[1] < lo || m[1] > hi) continue;
    let day: Record<string, unknown>;
    try { day = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')); } catch { continue; }
    const push = (hour: string, e: Record<string, unknown>) => {
      if (e && typeof e.taskId === 'string' && wanted(e.taskId)) {
        const list = out.get(e.taskId) ?? [];
        out.set(e.taskId, list);
        list.push({
          date: m[1], hour,
          entryMode: String(e.entryMode || 'logged'),
          planStatus: typeof e.planStatus === 'string' ? e.planStatus : undefined,
          autoPlanned: e.autoPlannedFromDueTime === true,
        });
      }
    };
    for (const [hour, e] of Object.entries(day)) {
      if (hour === 'ranges' && Array.isArray(e)) e.forEach((r) => push(`${r.start}–${r.end}`, r));
      else if (e && typeof e === 'object' && !Array.isArray(e)) push(hour, e as Record<string, unknown>);
    }
  }
  return out;
}

/** Every open (not completed, not daily) task on both lists, subtasks included. */
export function openTaskRefs(): BriefTaskRef[] {
  const pending = (t: Task) => !t.completed && !t.isDaily;
  return [
    ...flatten(readGeneralTasks('have-to-do').tasks).filter(pending).map((task) => ({ task, listType: 'have-to-do' as const })),
    ...flatten(readGeneralTasks('want-to-do').tasks).filter(pending).map((task) => ({ task, listType: 'want-to-do' as const })),
  ];
}

/**
 * The daily tasks. They never come due and are never finished, so they are no part of openTaskRefs (nothing
 * sorts, dates or hands them to OpenClaw's task work); each still opens to a workspace of its own.
 */
export function dailyRefs(): BriefTaskRef[] {
  const daily = (t: Task) => t.isDaily === true;
  return [
    ...flatten(readGeneralTasks('have-to-do').tasks).filter(daily).map((task) => ({ task, listType: 'have-to-do' as const })),
    ...flatten(readGeneralTasks('want-to-do').tasks).filter(daily).map((task) => ({ task, listType: 'want-to-do' as const })),
  ];
}

/**
 * What a workspace is opened on: an open task, a daily task, an experiment (lib/experiments/brief.ts), a learning
 * card (lib/learn/brief.ts) or a job's thread (jobs/thread/brief.ts). The workspace's own stores (its work, its tabs) ask this; everything about
 * lists, dates and OpenClaw's task work asks openTaskRefs.
 */
export function workspaceRef(taskId: string): BriefTaskRef | null {
  return openTaskRefs().find((r) => r.task.id === taskId) ?? dailyRefs().find((r) => r.task.id === taskId) ?? experimentRef(taskId) ?? learnRef(taskId) ?? jobRef(taskId);
}

/**
 * What a workspace can still be read for: anything it can be opened on, and a finished task that was a step of
 * a job's thread, whose work stays a tab of that thread. Reads only: a finished step is never written to.
 */
export function readableRef(taskId: string): BriefTaskRef | null {
  const open = workspaceRef(taskId);
  if (open || !adoptedListingOf(taskId)) return open;
  const done = getCompletedTaskFromIndex(taskId);
  return done ? { task: done, listType: 'have-to-do' } : null;
}

/**
 * The rule-built briefs for several tasks, before OpenClaw's layer, by task id. Tasks that aren't open are left
 * out. Everything the rules read (the journal's day files, the completed index, the job stores) is read once.
 */
export function loadRuleBriefs(taskIds: string[], now = new Date(), tasks = openTaskRefs()): Map<string, TaskBrief> {
  const wanted = new Set(taskIds);
  const out = new Map<string, TaskBrief>();
  if (wanted.size === 0) return out;
  const journal = journalEntriesByTask((id) => wanted.has(id), now);
  const completed = Object.values(readCompletedTaskIndex().tasks).map((t) => ({ id: t.id, text: t.text, completedAt: t.completedAt }));
  let listings: ReturnType<typeof readJobListings>['listings'] | null = null;
  let applications: ReturnType<typeof readJobApplicationsStore>['applications'] | null = null;
  // Read once for every brief: tasks whose own part is done and that only wait on a reply are not overdue.
  const waitingOnly = waitingOnlyIds();

  for (const ref of tasks) {
    const taskId = ref.task.id;
    if (!wanted.has(taskId)) continue;
    // Online assessments link their application; the listing is keyed by the same id.
    let job = null;
    const appId = /\/jobs\?application=([0-9a-f-]{36})/.exec(withoutEmailText(ref.task.notesMarkdown || ''))?.[1];
    if (appId) {
      listings ??= readJobListings().listings;
      applications ??= readJobApplicationsStore().applications;
      job = { listing: listings.find((l) => l.id === appId) ?? null, submittedAt: applications[appId]?.submittedAt ?? null };
    }
    const brief = buildTaskBrief({ taskId, tasks, completed, journal: journal.get(taskId) ?? [], job, waitingOnly, now });
    if (brief) out.set(taskId, brief);
  }
  // A task of a project carries the project's timeline, the same one in each of its tasks.
  for (const [taskId, timeline] of timelinesFor([...out.keys()], now.getTime())) out.get(taskId)!.project = timeline;
  return out;
}

/**
 * The rule-built brief for one task, before OpenClaw's layer. Null when the task isn't open.
 */
export function loadRuleBrief(taskId: string, now = new Date(), tasks = openTaskRefs()): TaskBrief | null {
  return loadRuleBriefs([taskId], now, tasks).get(taskId) ?? null;
}

/** The folds the Journal made by itself that can still be taken back, by the task each was folded into. */
function ruleFolds(now: Date): Map<string, MergeRecord[]> {
  const out = new Map<string, MergeRecord[]>();
  let records: MergeRecord[];
  try { records = readMerges(); } catch { return out; }
  for (const record of records) {
    if (record.by !== 'rule' || record.undoneAt || now.getTime() - Date.parse(record.at) > RULE_FOLD_UNDO_MS) continue;
    out.set(record.intoId, [...out.get(record.intoId) ?? [], record]);
  }
  return out;
}

/**
 * A task the Journal folded another into by itself says so first, with what made the two one piece of work, and
 * offers to take it back: he did not ask for it, and may find it only when he opens the task.
 */
function withFolds(brief: TaskBrief, folds: MergeRecord[] | undefined): TaskBrief {
  if (!folds?.length) return brief;
  const said = folds.map((record) => ({
    level: 'info' as const, src: 'rule' as const,
    text: `The Journal folded “${record.from.text}” into this task by itself: both were due ${record.from.dueDate ?? 'at the same time'}${record.from.dueTimeStart ? ` ${record.from.dueTimeStart}` : ''} and both have the step “${record.shared?.text ?? 'the same step'}”.`,
    action: { kind: 'unmerge' as const, id: `unmerge-${record.id}`, done: false, label: 'Take it back', mergeId: record.id, title: record.from.text },
  }));
  return { ...brief, flags: [...said, ...brief.flags] };
}

/**
 * The brief with its next step no staler than where the task stands: its progress (a job step's is the job's) and
 * its workspace's work, when either moved on after OpenClaw's fill read the task (lib/task-standing.ts).
 */
function standing(brief: TaskBrief, task: Task, record: AgentRecord | undefined, threads: Record<string, ThreadRecord>, work: HookWorkRecord | undefined): TaskBrief {
  const listingId = adoptedListingOf(task.id, threads);
  const jobProgress = listingId ? threads[listingId]?.progress ?? null : null;
  return withFreshNext(brief, {
    progress: parseProgress(listingId ? jobProgress ?? '' : task.notesMarkdown),
    made: layerOrigin(record),
    fingerprint: fillFingerprint(task, jobProgress),
    work: work?.body ? { blocks: readBlocks(work.body), updatedAt: work.updatedAt } : null,
  });
}

/**
 * Why each capture the capture pass kept out of Current was kept out (the reason it gave in the capture ledger), by
 * task id: only those still out of both Current lists. A capture he put in Current since has nothing to explain.
 */
function keptOutReasons(): Map<string, string> {
  const reasons = readKeptOutReasons();
  if (reasons.size) for (const id of [...readCurrentTaskIds('have-to-do'), ...readCurrentTaskIds('want-to-do')]) reasons.delete(id);
  return reasons;
}

const withKeptOut = (brief: TaskBrief, reason: string | undefined): TaskBrief => (reason ? { ...brief, keptOut: reason } : brief);

/**
 * The brief as the Horizon shows it: the rules' brief with OpenClaw's layer merged in, and, for a capture kept out of
 * Current, why (the sky's many briefs, loadTaskBriefs, leave that out: only the open task's workspace draws it).
 */
export function loadTaskBrief(taskId: string, now = new Date()): TaskBrief | null {
  // An experiment opens to the same workspace as a task; its brief comes from the experiment record.
  const experiment = experimentBrief(taskId, now);
  if (experiment) return experiment;
  // So does a learning card; its brief comes from the card.
  const card = learnBrief(taskId, now);
  if (card) return card;
  // So does a job's thread; its brief comes from the casebook.
  const job = jobBrief(taskId, now);
  if (job) return withGuess(job);
  let tasks = openTaskRefs();
  // A daily task is not among the open ones; its workspace still gets the rules' brief of it.
  if (!tasks.some((r) => r.task.id === taskId)) {
    const daily = dailyRefs().find((r) => r.task.id === taskId);
    if (daily) tasks = [...tasks, daily];
  }
  const brief = loadRuleBrief(taskId, now, tasks);
  if (!brief) return null;
  const record = readAgentRecord(taskId);
  const task = tasks.find((r) => r.task.id === taskId)!.task;
  const merged = mergeAgentLayer(brief, record, { tasks: new Map(tasks.map((r) => [r.task.id, r])), now });
  const folded = withFolds(standing(merged, task, record, readThreads(), readHookWorkRecords()[taskId]), ruleFolds(now).get(taskId));
  return withGuess(withKeptOut(folded, keptOutReasons().get(taskId)));
}

/** A task made from an employer's email whose posting is a guess says so, until it is confirmed or moved. */
function withGuess(brief: TaskBrief): TaskBrief {
  const postingGuess = postingGuessOf(brief.id);
  return postingGuess ? { ...brief, postingGuess } : brief;
}

/** Several briefs as the Horizon shows them, by task id: one read of everything, however many tasks. */
export function loadTaskBriefs(taskIds: string[], now = new Date()): Map<string, TaskBrief> {
  const tasks = openTaskRefs();
  const records = readAgentRecords();
  const ctx = { tasks: new Map(tasks.map((r) => [r.task.id, r])), now };
  const out = new Map<string, TaskBrief>();
  const folds = ruleFolds(now);
  const threads = readThreads();
  const works = readHookWorkRecords();
  for (const [taskId, brief] of loadRuleBriefs(taskIds, now, tasks)) {
    const merged = mergeAgentLayer(brief, records[taskId], ctx);
    out.set(taskId, withFolds(standing(merged, ctx.tasks.get(taskId)!.task, records[taskId], threads, works[taskId]), folds.get(taskId)));
  }
  return out;
}
