// The far side as the page sees it: every open task with no deadline, in the order OpenClaw ranked them by payoff
// of doing it now. A task OpenClaw has not placed yet still gets a slice by rule and a position (after the placed
// ones), so the far side is never empty before the first ranking pass.
// Pure: no filesystem, so the loader (src/app/api/tasks/far/rank.ts), the ranker and the tests share it.
import type { Task } from '@/lib/types';
import { GROUP_JOBS, GROUP_LIFE, GROUP_OTHER, groupFor, impliedOaDue, parseDue, shortenTask } from '@/lib/horizon';
import { TRACK_LEVEL_UP, TRACK_RECHARGE, trackFor, type WantTrack } from '@/lib/want-tracks';
import { sliceAssigned, UNPLACED_SLICE, type FarSideFile, type FarSideView, type FarSliceRequest, type FarTask } from './types';

export type FarListType = FarTask['listType'];

export interface FarDomainEntry {
  task: Task;
  listType: FarListType;
  index: number;   // position in its own list among the far side's tasks
}

function flatten(tasks: Task[]): Task[] {
  const out: Task[] = [];
  const walk = (list: Task[]) => list.forEach((t) => { out.push(t); if (t.childTasks?.length) walk(t.childTasks); });
  walk(tasks);
  return out;
}

/** Whether a task has a deadline, the way today's side reads one (an OA's implied date counts on have-to-do). */
export function hasDeadline(task: Task, listType: FarListType): boolean {
  return !!parseDue(task) || (listType === 'have-to-do' && !!impliedOaDue(task));
}

/**
 * The ids of open tasks that sit under another open task, by `parentTaskId` or nested as `childTasks`: the parent
 * stands for them, and they are its steps (lib/task-brief.ts).
 */
function carriedIds(lists: Task[][]): Set<string> {
  const parentOf = new Map<string, string>();
  const open = new Set<string>();
  const walk = (list: Task[], parent: string | null) => list.forEach((t) => {
    if (!t.completed) open.add(t.id);
    const above = t.parentTaskId || parent;
    if (above) parentOf.set(t.id, above);
    if (t.childTasks?.length) walk(t.childTasks, t.id);
  });
  lists.forEach((list) => walk(list, null));
  const out = new Set<string>();
  for (const [id, parent] of parentOf) if (open.has(parent)) out.add(id);
  return out;
}

/**
 * The tasks the far side is about: open, not daily, no due date and no implied OA date. A task kept under another
 * open task (a grocery item under the grocery list, a course's steps under the course) is not one: its parent is,
 * and carries it. Have-to-do first, then want-to-do, each in list order.
 */
export function farDomain(haveToDo: Task[], wantToDo: Task[]): FarDomainEntry[] {
  const out: FarDomainEntry[] = [];
  const carried = carriedIds([haveToDo, wantToDo]);
  for (const [listType, list] of [['have-to-do', haveToDo], ['want-to-do', wantToDo]] as const) {
    let index = 0;
    for (const task of flatten(list)) {
      if (task.completed || task.isDaily) continue;
      if (hasDeadline(task, listType)) continue;
      if (carried.has(task.id)) continue;
      out.push({ task, listType, index: index++ });
    }
  }
  return out;
}

/** Slice keys a place may name: every fixed slice, and fluid ones that have a name. */
export function assignedSliceKeys(file: Pick<FarSideFile, 'slices'>): Set<string> {
  return new Set(file.slices.filter(sliceAssigned).map((s) => s.key));
}

/** The slice for a task OpenClaw has not placed: its want track, or Jobs → Career, a course → the school slice, else Life. */
export function ruleSlice(entry: Pick<FarDomainEntry, 'task' | 'listType'>, file: Pick<FarSideFile, 'slices'>, wantTracks: readonly WantTrack[]): string {
  const keys = assignedSliceKeys(file);
  const { label } = shortenTask(entry.task.text);
  let key = 'life';
  if (entry.listType === 'want-to-do') {
    const track = trackFor(entry.task, label, wantTracks);
    key = track === TRACK_RECHARGE ? 'recharge' : track === TRACK_LEVEL_UP ? 'level-up' : 'life';
  } else {
    const group = groupFor(entry.task.text, label, entry.listType);
    if (group === GROUP_JOBS) key = 'career';
    else if (group !== GROUP_LIFE && group !== GROUP_OTHER && keys.has('fluidA')) key = 'fluidA';
  }
  if (keys.has(key)) return key;
  if (keys.has('life')) return 'life';
  return UNPLACED_SLICE;
}

/** OpenClaw's open slice request (at most one is open), as a copy; null when there is none. */
export function openSliceRequest(file: Pick<FarSideFile, 'requests'>): FarSliceRequest | null {
  const open = file.requests.find((r) => r.status === 'open');
  return open ? { ...open } : null;
}

export interface FarSideInputs {
  haveToDo: Task[];
  wantToDo: Task[];
  file: FarSideFile;
  currentRanks: Record<string, number>;   // his Current-queue position (0 = first) within the task's own list
  wantTracks: readonly WantTrack[];
  now: Date;
}

/**
 * The far side's slices and tasks in ranking order: the strict head first, then placed tasks by score, then the
 * ones not placed yet. Ties go to his Current queue, then to the position in the task's own list (the two lists
 * interleave, so neither crowds the other out).
 */
export function buildFarSide(input: FarSideInputs): FarSideView {
  const { file } = input;
  const keys = assignedSliceKeys(file);
  const headAt = new Map(file.head.map((id, i) => [id, i]));
  const rows = farDomain(input.haveToDo, input.wantToDo).map((entry) => {
    const { task, listType } = entry;
    const place = file.places[task.id];
    const valid = !!place && keys.has(place.slice);
    const origin = file.origin[task.id];
    const view: FarTask = {
      id: task.id,
      listType,
      title: task.text,
      short: shortenTask(task.text).short,
      slice: valid ? place.slice : ruleSlice(entry, file, input.wantTracks),
      ...(task.projects?.length ? { project: task.projects[0] } : {}),
      placed: valid,
      theirs: origin?.by === 'openclaw' && !origin.approvedAt,
      score: valid ? place.score : null,
      why: valid ? place.why : '',
    };
    return { view, listType, index: entry.index, head: valid ? headAt.get(task.id) : undefined };
  });
  const tier = (r: (typeof rows)[number]) => (r.head !== undefined ? 0 : r.view.placed ? 1 : 2);
  const rank = (id: string) => input.currentRanks[id] ?? Number.POSITIVE_INFINITY;
  rows.sort((a, b) =>
    tier(a) - tier(b)
    || (a.head ?? 0) - (b.head ?? 0)
    || (b.view.score ?? 0) - (a.view.score ?? 0)
    || (rank(a.view.id) === rank(b.view.id) ? 0 : rank(a.view.id) < rank(b.view.id) ? -1 : 1)
    || a.index - b.index
    || (a.listType === b.listType ? 0 : a.listType === 'have-to-do' ? -1 : 1)
    || a.view.id.localeCompare(b.view.id));
  return {
    slices: file.slices.filter((s) => sliceAssigned(s)).map((s) => ({ ...s })),
    tasks: rows.map((r) => r.view),
    request: openSliceRequest(file),
  };
}
