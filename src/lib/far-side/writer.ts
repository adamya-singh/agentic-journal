// OpenClaw's way in to the far side (Part 3 of the far-side plan): it adds ordinary tasks, marked in far-side.json as
// its own (`origin`) until Adamya presses Approve in the task's workspace; it may withdraw only its own tasks he has
// not approved; it reads one digest before a pass; and the old action cards are converted to tasks once. Called by
// scripts/far-side.ts (a second process, so every list write holds the agentic-journal CLI's lock) and by the server
// (the slice-request message). Server-side: reads and writes the Journal's files.
import { z } from 'zod';
import type { ListType, Task } from '@/lib/types';
import { isGenericLink } from '@/lib/deep-link';
import { withCliFileLock } from '@/lib/cli-file-lock';
import { quietHours } from '@/lib/task-work';
import { journalOriginFor } from '@/lib/same-origin';
import { telegramAvailable, telegramSend, telegramSendArgs, telegramTarget } from '@/lib/telegram';
import { CARD_SOURCES, type ActionCard, type CardSource } from '@/lib/action-cards/types';
import { convert, readCards } from '@/lib/action-cards/store';
import { NEW_NOTICED_PER_PASS, readOpenclawFolder, xRefreshState } from '@/lib/action-cards/digest';
import { buildNewTask, insertNewTask } from '@/app/api/tasks/add/create';
import { removeTask } from '@/app/api/tasks/remove/remove';
import { getGeneralTasksFilePath, readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '@/app/api/tasks/today/today-store-utils';
import { readLetGo, type LetGoRecord } from '@/app/api/tasks/let-go/let-go-store';
import { loadFarSide } from '@/app/api/tasks/far/rank';
import { FarSideError, mutateFarSide, readFarSide } from './store';
import type { FarOrigin, FarSideFile, FarSliceRequest } from './types';

// ───────────── what OpenClaw sends ─────────────

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s: string) => {
  const d = new Date(`${s}T12:00:00`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const text = (max: number) => z.string().trim().min(1).max(max);

export const taskInput = z.object({
  key: text(200),                                   // stable identity: "x:<account>:<postId>", "jobs:<company>:<role>:stuck"
  source: z.enum(CARD_SOURCES),
  title: text(140),                                 // a verb phrase: the task as it shows in his lists
  listType: z.enum(['have-to-do', 'want-to-do']).default('want-to-do'),
  what: text(1200),
  why: text(600),
  next: text(240),
  estimate: text(40).optional(),
  link: z.string().url().optional(),
  post: z.object({ author: text(120), handle: text(80), text: z.string().max(4000), url: z.string().url() }).strict().optional(),
  evidence: z.array(text(400)).max(6).optional(),
  dueDate: z.string().regex(DAY_RE, 'Use YYYY-MM-DD.').refine(realDay, 'Not a real day.').optional(),
  projects: z.array(text(60)).max(5).optional(),
}).strict();
export type TaskInput = z.input<typeof taskInput>;
type ParsedInput = z.output<typeof taskInput>;

function parseInput(value: unknown): ParsedInput {
  const r = taskInput.safeParse(value);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new FarSideError(`${issue.path.join('.') || 'task'}: ${issue.message}`);
  }
  return r.data;
}

const keyOf = (v: unknown) => (v && typeof v === 'object' && typeof (v as { key?: unknown }).key === 'string' ? (v as { key: string }).key : '?');

// ───────────── the notes OpenClaw writes on a task ─────────────

/** Everything above this line is OpenClaw's and is rewritten when it updates the task; what he adds below is kept. */
export const FAR_NOTES_MARKER = '_Written by OpenClaw from what it read. Anything you add below this line is kept._';

export const SOURCE_LABEL: Record<CardSource, string> = {
  x: 'Saved on X', jobs: 'Jobs', inbox: 'Inbox', compass: 'Compass', tasks: 'Tasks', other: 'Journal',
};

const quote = (s: string) => s.trim().split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');

/** The generated block: where it came from, what / why / next, the post, the evidence, the link, then the marker. */
export function buildFarNotes(input: Pick<ParsedInput, 'source' | 'what' | 'why' | 'next' | 'estimate' | 'post' | 'evidence' | 'link'>): string {
  const lines = [
    `From OpenClaw · ${SOURCE_LABEL[input.source]}`,
    '',
    `**What it is:** ${input.what}`,
    '',
    `**Why:** ${input.why}`,
    '',
    `**Next step:** ${input.next}${input.estimate ? ` (${input.estimate})` : ''}`,
  ];
  if (input.post) {
    lines.push('', quote(input.post.text || '(no text)'), `> — ${input.post.author} (@${input.post.handle.replace(/^@/, '')}) · ${input.post.url}`);
  }
  if (input.evidence?.length) lines.push('', '**What it read:**', ...input.evidence.map((e) => `- ${e}`));
  if (input.link) lines.push('', `**Link:** ${input.link}`);
  lines.push('', FAR_NOTES_MARKER);
  return lines.join('\n');
}

/** The new generated block over the old one; text below the marker (or notes with no marker at all) is kept. */
export function mergeFarNotes(generated: string, existing: string | undefined): string {
  if (!existing) return generated;
  const at = existing.indexOf(FAR_NOTES_MARKER);
  const his = at === -1 ? existing : existing.slice(at + FAR_NOTES_MARKER.length);
  return his.trim() ? `${generated}\n\n${his.trim()}` : generated;
}

// ───────────── where a task stands ─────────────

interface TaskLook {
  open: Map<string, { task: Task; listType: ListType }>;
  done: Map<string, { text: string; at: string }>;
  letGo: Map<string, LetGoRecord>;
}

function lookTasks(): TaskLook {
  const open = new Map<string, { task: Task; listType: ListType }>();
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    const walk = (list: Task[]) => list.forEach((task) => {
      if (!task.completed && !open.has(task.id)) open.set(task.id, { task, listType });
      if (task.childTasks?.length) walk(task.childTasks);
    });
    const tasks = readGeneralTasks(listType).tasks;
    walk(Array.isArray(tasks) ? tasks : []);
  }
  const done = new Map(Object.entries(readCompletedTaskIndex().tasks).map(([id, s]) => [id, { text: s.text, at: s.completedAt }]));
  const letGo = new Map<string, LetGoRecord>();
  for (const r of readLetGo().records) {
    letGo.set(r.id, r);
    for (const sub of r.subtasks ?? []) if (!letGo.has(sub.id)) letGo.set(sub.id, r);
  }
  return { open, done, letGo };
}

type TaskState =
  | { status: 'open'; task: Task; listType: ListType }
  | { status: 'done'; title: string; at: string }
  | { status: 'let-go'; title: string; at: string; reason?: string }
  | { status: 'removed' };

function taskState(taskId: string, look: TaskLook): TaskState {
  const open = look.open.get(taskId);
  if (open) return { status: 'open', ...open };
  const done = look.done.get(taskId);
  if (done) return { status: 'done', title: done.text, at: done.at };
  const letGo = look.letGo.get(taskId);
  if (letGo) {
    const task = letGo.id === taskId ? letGo.task : letGo.subtasks.find((t) => t.id === taskId);
    return { status: 'let-go', title: task?.text ?? '', at: letGo.letGoAt, ...(letGo.reason ? { reason: letGo.reason } : {}) };
  }
  return { status: 'removed' };
}

const originByKey = (d: FarSideFile, key: string) => Object.entries(d.origin).find(([, o]) => o.key === key);
const day = (iso: string) => iso.slice(0, 10);

type Plan =
  | { action: 'add' }
  | { action: 'update'; taskId: string; listType: ListType }
  | { action: 'skip'; reason: string; taskId?: string };

/** What writing a task with this key would do now. Never brings back something he closed or OpenClaw withdrew. */
function planFor(key: string, d: FarSideFile, look: TaskLook, cards: ActionCard[]): Plan {
  const withdrawn = d.withdrawn[key];
  if (withdrawn) return { action: 'skip', reason: `OpenClaw withdrew it on ${day(withdrawn.at)}: ${withdrawn.why}` };
  const found = originByKey(d, key);
  if (found) {
    const [taskId] = found;
    const state = taskState(taskId, look);
    if (state.status === 'open') return { action: 'update', taskId, listType: state.listType };
    if (state.status === 'done') return { action: 'skip', taskId, reason: `He finished it on ${day(state.at)}.` };
    if (state.status === 'let-go') return { action: 'skip', taskId, reason: `He let it go on ${day(state.at)}${state.reason ? `: ${state.reason}` : '.'}` };
    return { action: 'skip', taskId, reason: 'He removed it.' };
  }
  // The old action card with the same key, where it was answered before the far side took tasks.
  const card = cards.find((c) => c.key === key);
  if (card?.status === 'dismissed') return { action: 'skip', reason: `He dismissed its action card${card.decision?.reason ? `: ${card.decision.reason}` : '.'}` };
  if (card?.status === 'agreed') return { action: 'skip', reason: 'He agreed to its action card, which made its task then.', ...(card.decision?.taskId ? { taskId: card.decision.taskId } : {}) };
  if (card?.status === 'handed') return { action: 'skip', reason: 'Its action card is handed to the task worker.' };
  if (card?.status === 'converted') return { action: 'skip', reason: `Its action card was converted${card.converted?.note ? `: ${card.converted.note}` : '.'}` };
  return { action: 'add' };
}

// ───────────── adding and updating ─────────────

export interface AddResult {
  key: string;
  action: 'added' | 'updated' | 'skipped';
  taskId?: string;
  changed?: boolean;       // updated: whether the notes changed
  reason?: string;         // skipped: why
}

const originFields = (input: ParsedInput) => ({
  source: input.source,
  ...(input.link ? { link: input.link } : {}),
  ...(input.post ? { post: { author: input.post.author, handle: input.post.handle, text: input.post.text, url: input.post.url } } : {}),
});

function findTask(tasks: Task[], taskId: string): Task | undefined {
  for (const task of tasks) {
    if (task.id === taskId) return task;
    const nested = task.childTasks?.length ? findTask(task.childTasks, taskId) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

/** Rewrites the generated block of an open task's notes. Null when the task is gone from its list. */
function rewriteNotes(taskId: string, listType: ListType, generated: string): boolean | null {
  return withCliFileLock(getGeneralTasksFilePath(listType), () => {
    const data = readGeneralTasks(listType);
    const task = findTask(data.tasks, taskId);
    if (!task || task.completed) return null;
    const merged = mergeFarNotes(generated, task.notesMarkdown);
    if (merged === task.notesMarkdown) return false;
    task.notesMarkdown = merged;
    writeGeneralTasks(data, listType);
    return true;
  });
}

/** One task, under the far side's lock: the plan, the list write, then the origin. */
function addOne(input: ParsedInput, now: Date, extra: { cardId?: string } = {}): AddResult {
  return mutateFarSide((d) => {
    const plan = planFor(input.key, d, lookTasks(), readCards());
    if (plan.action === 'skip') return { key: input.key, action: 'skipped', reason: plan.reason, ...(plan.taskId ? { taskId: plan.taskId } : {}) };
    const notes = buildFarNotes(input);
    if (plan.action === 'update') {
      const changed = rewriteNotes(plan.taskId, plan.listType, notes);
      if (changed === null) throw new FarSideError(`The task for ${input.key} left its list while it was being updated. Try again.`, 409);
      const origin = d.origin[plan.taskId];
      delete origin.link;
      delete origin.post;
      Object.assign(origin, originFields(input));
      if (extra.cardId) origin.cardId ??= extra.cardId;
      return { key: input.key, action: 'updated', taskId: plan.taskId, changed };
    }
    const built = buildNewTask({
      task: input.title,
      listType: input.listType,
      notesMarkdown: notes,
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.projects?.length ? { projects: input.projects } : {}),
    });
    if (!built.ok) throw new FarSideError(`${input.key}: ${built.error}`);
    const inserted = insertNewTask(built.task, built.listType, '', { cliLock: true });
    if (!inserted.ok) throw new FarSideError(`${input.key}: ${inserted.error}`);
    const origin: FarOrigin = {
      by: 'openclaw', key: input.key, ...originFields(input),
      ...(extra.cardId ? { cardId: extra.cardId } : {}),
      createdAt: now.toISOString(),
    };
    d.origin[built.task.id] = origin;
    return { key: input.key, action: 'added', taskId: built.task.id };
  });
}

/** Problems with a batch, before anything is written: each invalid entry, and keys given twice. */
function batchProblems(values: unknown[]): { key: string; error: string }[] {
  const problems: { key: string; error: string }[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    try {
      const input = parseInput(v);
      if (seen.has(input.key)) problems.push({ key: input.key, error: 'This key is in the file twice.' });
      seen.add(input.key);
    } catch (e) {
      problems.push({ key: keyOf(v), error: e instanceof Error ? e.message : String(e) });
    }
  }
  return problems;
}

/**
 * Adds OpenClaw's tasks, or updates the ones it already wrote (by key), all-or-nothing on validation: one invalid
 * entry and nothing is written. An update rewrites only the generated block of the task's notes, never its title or
 * anything he typed. A key OpenClaw withdrew, or whose task he finished, let go or removed, is skipped.
 */
export function addOpenClawTasks(values: unknown[], now = new Date()): AddResult[] {
  if (!Array.isArray(values) || values.length === 0) throw new FarSideError('Give an array of at least one task.');
  const problems = batchProblems(values);
  if (problems.length) throw new FarSideError(`Nothing written. Invalid: ${problems.map((p) => `${p.key}: ${p.error}`).join('; ')}`);
  return values.map((v) => addOne(parseInput(v), now));
}

export interface ValidateResult {
  key: string;
  action: 'add' | 'update' | 'skip' | 'invalid';
  taskId?: string;
  reason?: string;
  error?: string;
  warnings?: string[];
}

/** What `addOpenClawTasks` would do with these, without writing anything. */
export function validateOpenClawTasks(values: unknown[]): ValidateResult[] {
  if (!Array.isArray(values)) throw new FarSideError('Give an array of tasks.');
  const d = readFarSide();
  const look = lookTasks();
  const cards = readCards();
  const seen = new Set<string>();
  return values.map((v) => {
    let input: ParsedInput;
    try {
      input = parseInput(v);
    } catch (e) {
      return { key: keyOf(v), action: 'invalid' as const, error: e instanceof Error ? e.message : String(e) };
    }
    if (seen.has(input.key)) return { key: input.key, action: 'invalid' as const, error: 'This key is in the file twice.' };
    seen.add(input.key);
    const warnings: string[] = [];
    if (isGenericLink(input.link)) {
      warnings.push(`link ${input.link} is a home or list page. Use the page for the thing itself (the assignment, form, posting or doc) if you can find it.`);
    }
    if (input.dueDate) warnings.push(`dueDate ${input.dueDate} puts this task on today's side. Keep it only for a real deadline you read.`);
    const plan = planFor(input.key, d, look, cards);
    const base = { key: input.key, ...(warnings.length ? { warnings } : {}) };
    if (plan.action === 'skip') return { ...base, action: 'skip' as const, reason: plan.reason, ...(plan.taskId ? { taskId: plan.taskId } : {}) };
    if (plan.action === 'update') return { ...base, action: 'update' as const, taskId: plan.taskId };
    return { ...base, action: 'add' as const };
  });
}

// ───────────── withdrawing ─────────────

/**
 * OpenClaw takes back a task it wrote because its reason went away. Only its own task, not approved, still open; the
 * key is remembered so the task is not written again.
 */
export function withdrawOpenClawTask(key: string, why: string, now = new Date()): { key: string; taskId: string; title: string } {
  const reason = why.replace(/\s+/g, ' ').trim();
  if (!key.trim()) throw new FarSideError('Say which task: --key <its key>.');
  if (!reason) throw new FarSideError('Say why it is being withdrawn.');
  return mutateFarSide((d) => {
    const found = originByKey(d, key);
    if (!found) {
      if (d.withdrawn[key]) throw new FarSideError(`${key} was already withdrawn on ${day(d.withdrawn[key].at)}.`, 409);
      throw new FarSideError(`No task OpenClaw wrote has the key ${key}.`, 404);
    }
    const [taskId, origin] = found;
    if (origin.approvedAt) throw new FarSideError(`Adamya approved ${key} on ${day(origin.approvedAt)}: it is his task now, and stays.`, 409);
    const state = taskState(taskId, lookTasks());
    if (state.status !== 'open') {
      const what = state.status === 'done' ? 'finished it' : state.status === 'let-go' ? 'let it go' : 'removed it';
      throw new FarSideError(`Adamya already ${what}; there is nothing to withdraw.`, 409);
    }
    const removed = removeTask(taskId, state.listType, { cliLock: true });
    if (!removed.removed) {
      throw new FarSideError(removed.reason === 'has-subtasks'
        ? `Adamya added subtasks to ${key}; it is his work now and stays.`
        : `The task for ${key} left its list meanwhile. Run digest again.`, 409);
    }
    delete d.origin[taskId];
    delete d.places[taskId];
    delete d.rankFailures[taskId];
    d.head = d.head.filter((id) => id !== taskId);
    d.withdrawn[key] = { at: now.toISOString(), why: reason.slice(0, 300), title: state.task.text };
    return { key, taskId, title: state.task.text };
  });
}

// ───────────── the digest ─────────────

export type OwnTaskStatus = 'unapproved' | 'approved' | 'done' | 'let-go' | 'removed' | 'withdrawn';

const LET_GO_REASONS = 20;
const since = (t: { createdAt: string } | { withdrawnAt: string }) => ('createdAt' in t ? t.createdAt : t.withdrawnAt);

/** Everything OpenClaw reads before a pass, in one read. */
export function farDigest(now = new Date()) {
  const file = readFarSide();
  const view = loadFarSide(now);
  const look = lookTasks();
  const placeOf = new Map(view.tasks.map((t) => [t.id, t]));
  const perSlice: Record<string, number> = {};
  for (const t of view.tasks) perSlice[t.slice] = (perSlice[t.slice] ?? 0) + 1;

  const own = Object.entries(file.origin).map(([taskId, o]) => {
    const state = taskState(taskId, look);
    const status: OwnTaskStatus = state.status === 'open' ? (o.approvedAt ? 'approved' : 'unapproved') : state.status;
    const shown = placeOf.get(taskId);
    return {
      key: o.key,
      taskId,
      title: state.status === 'open' ? state.task.text : state.status === 'removed' ? '' : state.title,
      source: o.source,
      status,
      createdAt: o.createdAt,
      ...(o.approvedAt ? { approvedAt: o.approvedAt } : {}),
      ...(state.status === 'done' ? { doneAt: state.at } : {}),
      ...(state.status === 'let-go' ? { letGoAt: state.at, ...(state.reason ? { letGoReason: state.reason } : {}) } : {}),
      ...(shown ? { slice: shown.slice, score: shown.score } : {}),
      ...(o.link ? { link: o.link } : {}),
    };
  });
  const withdrawn = Object.entries(file.withdrawn).map(([key, w]) => ({
    key, taskId: null, title: w.title ?? '', status: 'withdrawn' as const, withdrawnAt: w.at, why: w.why,
  }));
  const ownIds = new Set(Object.keys(file.origin));
  const letGoReasons = readLetGo().records
    .filter((r) => r.reason)
    .sort((a, b) => b.letGoAt.localeCompare(a.letGoAt))
    .slice(0, LET_GO_REASONS)
    .map((r) => ({ title: r.task.text, reason: r.reason!, at: r.letGoAt, openclawsTask: ownIds.has(r.id) }));

  const folder = readOpenclawFolder();
  const cards = readCards();
  const posts = (folder?.posts ?? []).map((p) => {
    const key = `x:${p.key}`;
    const found = originByKey(file, key) ?? Object.entries(file.origin).find(([, o]) => o.post?.url === p.url);
    const mine = found ? own.find((t) => t.taskId === found[0]) : undefined;
    const task = mine ? { key: mine.key, taskId: mine.taskId, status: mine.status }
      : file.withdrawn[key] ? { key, taskId: null, status: 'withdrawn' as const }
        : null;
    const card = cards.find((c) => c.bookmarkKey === p.key);
    return { ...p, task, card: card ? { key: card.key, status: card.status } : null };
  });

  return {
    now: now.toISOString(),
    slices: file.slices.map((s) => ({ key: s.key, name: s.name, about: s.about, fluid: s.fluid, since: s.since, tasks: perSlice[s.key] ?? 0 })),
    counts: {
      farSide: view.tasks.length,
      placed: view.tasks.filter((t) => t.placed).length,
      theirs: view.tasks.filter((t) => t.theirs).length,
      perSlice,
    },
    request: view.request,
    tasks: [...own, ...withdrawn].sort((a, b) => since(b).localeCompare(since(a))),
    letGoReasons,
    openclawFolder: folder ? { id: folder.id, name: folder.name, lastRefresh: folder.lastRefresh, posts } : null,
    xRefresh: xRefreshState(now, folder),
    limits: { newNoticedPerPass: NEW_NOTICED_PER_PASS },
  };
}

// ───────────── converting the action cards, once ─────────────

export type MigrateAction = 'stays-in-jobs' | 'existing-task' | 'new-task' | 'skipped' | 'invalid';

export interface MigrateRow {
  cardId: string;
  key: string;
  short: string;
  action: MigrateAction;
  taskId?: string;
  reason?: string;
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** A card as a task OpenClaw writes: no due date even when its outcome had one. */
export function cardTaskInput(card: ActionCard): TaskInput {
  const outcome = card.outcomes.find((o) => o.kind === 'task');
  return {
    key: card.key,
    source: card.source,
    title: clip(card.title.trim(), 140),
    listType: outcome?.listType ?? (card.source === 'jobs' ? 'have-to-do' : 'want-to-do'),
    what: card.what,
    why: card.why.text,
    next: card.next,
    ...(card.estimate?.trim() ? { estimate: clip(card.estimate.trim(), 40) } : {}),
    ...(card.link ? { link: card.link } : {}),
    ...(card.post ? { post: { author: card.post.author, handle: card.post.handle, text: card.post.text, url: card.post.url } } : {}),
    ...(card.evidence?.length ? { evidence: card.evidence.slice(0, 6).map((e) => clip(e.text, 400)) } : {}),
  };
}

const isApply = (card: ActionCard) => card.source === 'jobs' && card.kind.trim().toLowerCase() === 'apply';

/**
 * The one-time move from action cards to tasks. Each open or snoozed card: a jobs card of kind Apply stays on the Jobs
 * board (closed, no task); a card whose outcome names an open task is closed onto that task (marked OpenClaw's and
 * approved when it has no origin, since it was already his); every other card becomes a task OpenClaw wrote, not
 * approved. Converted cards are closed with status `converted`, so a second run does nothing. `dryRun` writes nothing.
 */
export function migrateCards(opts: { dryRun?: boolean } = {}, now = new Date()) {
  const dryRun = !!opts.dryRun;
  const rows: MigrateRow[] = [];
  const todo = readCards().filter((c) => c.status === 'open' || c.status === 'snoozed');
  for (const card of todo) {
    const row = { cardId: card.id, key: card.key, short: card.short };
    if (isApply(card)) {
      if (!dryRun) convert(card.id, { note: 'stays on the Jobs board' }, now);
      rows.push({ ...row, action: 'stays-in-jobs' });
      continue;
    }
    const look = lookTasks();
    const named = card.outcomes.find((o) => o.taskId && look.open.has(o.taskId))?.taskId;
    if (named) {
      if (!dryRun) {
        mutateFarSide((d) => {
          d.origin[named] ??= {
            by: 'openclaw', key: card.key, source: card.source,
            ...(card.link ? { link: card.link } : {}),
            ...(card.post ? { post: { author: card.post.author, handle: card.post.handle, text: card.post.text, url: card.post.url } } : {}),
            cardId: card.id, createdAt: now.toISOString(), approvedAt: now.toISOString(),
          };
        });
        convert(card.id, { taskId: named }, now);
      }
      rows.push({ ...row, action: 'existing-task', taskId: named });
      continue;
    }
    let input: ParsedInput;
    try {
      input = parseInput(cardTaskInput(card));
    } catch (e) {
      rows.push({ ...row, action: 'invalid', reason: e instanceof Error ? e.message : String(e) });
      continue;
    }
    if (dryRun) {
      const plan = planFor(input.key, readFarSide(), look, readCards());
      rows.push(plan.action === 'add' ? { ...row, action: 'new-task' }
        : plan.action === 'update' ? { ...row, action: 'existing-task', taskId: plan.taskId }
          : { ...row, action: 'skipped', reason: plan.reason, ...(plan.taskId ? { taskId: plan.taskId } : {}) });
      continue;
    }
    const result = addOne(input, now, { cardId: card.id });
    if (result.action === 'skipped') {
      convert(card.id, { note: `not made a task: ${result.reason ?? ''}`.trim() }, now);
      rows.push({ ...row, action: 'skipped', reason: result.reason, ...(result.taskId ? { taskId: result.taskId } : {}) });
    } else {
      convert(card.id, { taskId: result.taskId }, now);
      rows.push({ ...row, action: result.action === 'added' ? 'new-task' : 'existing-task', taskId: result.taskId });
    }
  }
  const counts: Record<MigrateAction, number> = { 'stays-in-jobs': 0, 'existing-task': 0, 'new-task': 0, skipped: 0, invalid: 0 };
  for (const r of rows) counts[r.action] += 1;
  return { dryRun, cards: rows.length, counts, rows };
}

// ───────────── the slice request message ─────────────

export const farSliceNotifyDisabled = () => process.env.FAR_SLICE_NOTIFY_DISABLED === '1';
export const SLICE_NOTIFY_TRIES = 3;

export interface SliceNotifyDeps {
  available: () => boolean;
  target: () => Promise<string | null>;
  send: (args: string[]) => Promise<string>;
  origin: () => string;
}

export const sliceNotifyCliDeps: SliceNotifyDeps = {
  available: telegramAvailable, target: telegramTarget, send: telegramSend, origin: () => journalOriginFor(true),
};

export interface SliceNotifyResult {
  decision: 'disabled' | 'nothing' | 'quiet' | 'no-cli' | 'no-target' | 'busy' | 'sent' | 'failed';
  requestId?: string;
  message?: string;
  error?: string;
}

const plain = (s: string) => s.replace(/[*`~_]/g, '').replace(/\s+/g, ' ').trim();

/** Plain text: which slice, what it would become, why, and where he answers. */
export function buildSliceRequestMessage(request: FarSliceRequest, sliceName: string, origin: string): string {
  return [
    `OpenClaw asks to turn your far-side slice "${plain(sliceName)}" into "${plain(request.name)}".`,
    `It would hold: ${plain(request.about)}`,
    `Why: ${plain(request.why)}`,
    `Accept or decline it on the far side of the Journal's home page (press the sun): ${origin.replace(/\/+$/, '')}/`,
  ].join('\n');
}

const NOTIFY_STATE = Symbol.for('agentic-journal.far-slice-notify');
function notifyState(): { inFlight: boolean; loggedNoTarget: boolean } {
  const g = globalThis as { [NOTIFY_STATE]?: { inFlight: boolean; loggedNoTarget: boolean } };
  return (g[NOTIFY_STATE] ??= { inFlight: false, loggedNoTarget: false });
}

/**
 * One Telegram message for an open slice request nobody has told him about, never in quiet hours (23:00–08:00). A
 * failed send is tried again on a later tick, three tries in all. FAR_SLICE_NOTIFY_DISABLED=1 turns it off. Never
 * throws; safe to call on every tick.
 */
export async function notifySliceRequest(now = new Date(), deps: SliceNotifyDeps = sliceNotifyCliDeps): Promise<SliceNotifyResult> {
  const s = notifyState();
  if (s.inFlight) return { decision: 'busy' };
  s.inFlight = true;
  try {
    if (farSliceNotifyDisabled()) return { decision: 'disabled' };
    const file = readFarSide();
    const request = file.requests.find((r) => r.status === 'open' && !r.notifiedAt && (r.notifyTries ?? 0) < SLICE_NOTIFY_TRIES);
    if (!request) return { decision: 'nothing' };
    if (quietHours(now)) return { decision: 'quiet', requestId: request.id };
    if (!deps.available()) return { decision: 'no-cli', requestId: request.id };
    const target = await deps.target();
    if (!target) {
      if (!s.loggedNoTarget) console.warn('Far slice request: no Telegram target (set TASK_WORKER_TELEGRAM_TARGET); not sending');
      s.loggedNoTarget = true;
      return { decision: 'no-target', requestId: request.id };
    }
    const slice = file.slices.find((x) => x.key === request.sliceKey);
    const message = buildSliceRequestMessage(request, slice?.name || request.sliceKey, deps.origin());
    // Counted before it goes, so a send that hangs or dies still uses one of the three tries.
    mutateFarSide((d) => {
      const r = d.requests.find((x) => x.id === request.id);
      if (r) r.notifyTries = (r.notifyTries ?? 0) + 1;
    });
    try {
      await deps.send(telegramSendArgs(target, message));
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      console.error('Far slice request: send failed:', text);
      return { decision: 'failed', requestId: request.id, error: text };
    }
    mutateFarSide((d) => {
      const r = d.requests.find((x) => x.id === request.id);
      if (r) r.notifiedAt = now.toISOString();
    });
    return { decision: 'sent', requestId: request.id, message };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.error('Far slice request notify failed:', text);
    return { decision: 'failed', error: text };
  } finally {
    s.inFlight = false;
  }
}
