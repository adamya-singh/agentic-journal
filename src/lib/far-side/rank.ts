// OpenClaw ranks the far side (src/lib/far-side/build.ts) by payoff of doing each task now, 30 tasks to a turn with
// no tools, modelled on the task sort (src/lib/task-sort.ts). Each task gets a score 0-100, one slice and a short
// why. A task is ranked again when it changes, when its slice goes away, when the compass period changes, or after
// 30 days. Once nothing is left to rank, a second kind of turn puts the top 40 in a strict order (the head), so the
// part nearest the sun is a real ordering and not score noise; it runs again when the top 40's membership changes.
// Pure: no filesystem and no CLI, so the runner (src/app/api/tasks/far/rank.ts) and the tests share it.
import { localDay, quietHours } from '@/lib/task-work';
import { assignedSliceKeys, type FarDomainEntry, type FarListType } from './build';
import { sliceAssigned, type FarSideFile, type FarSideView, type FarSlice } from './types';

export const RANK_BATCH_SIZE = 30;
export const RANK_PACE_MS = 10 * 60_000;
export const RANK_DAILY_LIMIT = 12;
export const RANK_TURN_TIMEOUT_MS = 5 * 60_000;
export const RANK_FAILURE_LIMIT = 3;
export const RANK_FRESH_MS = 30 * 864e5;
export const HEAD_SIZE = 40;
export const ANCHOR_COUNT = 12;
export const RANK_NOTES_CHARS = 400;
export const RANK_WHY_MAX = 140;
const COMPASS_CHARS = 2500;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

// ───────────── what needs ranking ─────────────

/**
 * A new compass period: every place is marked stale (its fingerprint emptied), so every task is ranked again under
 * the new bets. Returns false when the period is unknown or unchanged.
 */
export function applyCompassChange(file: FarSideFile, period: string | null): boolean {
  if (!period || period === file.meta.lastCompassPeriod) return false;
  for (const place of Object.values(file.places)) place.fingerprint = '';
  file.meta.lastCompassPeriod = period;
  return true;
}

/**
 * The domain's tasks that need a (new) place, never-placed ones first, each group in domain order. A task left
 * unplaced RANK_FAILURE_LIMIT turns in a row rests until the next day (see countRankRun).
 */
export function rankCandidates<T extends Pick<FarDomainEntry, 'task'>>(
  domain: T[],
  file: FarSideFile,
  fingerprints: ReadonlyMap<string, string>,
  compassPeriod: string | null,
  now: Date
): T[] {
  const keys = assignedSliceKeys(file);
  const newPeriod = !!compassPeriod && compassPeriod !== file.meta.lastCompassPeriod;
  const fresh: T[] = [], stale: T[] = [];
  for (const entry of domain) {
    const id = entry.task.id;
    if ((file.rankFailures[id] ?? 0) >= RANK_FAILURE_LIMIT) continue;
    const place = file.places[id];
    if (!place) { fresh.push(entry); continue; }
    const old = !(now.getTime() - Date.parse(place.at) < RANK_FRESH_MS);
    if (newPeriod || old || !keys.has(place.slice) || place.fingerprint !== (fingerprints.get(id) ?? '')) stale.push(entry);
  }
  return [...fresh, ...stale];
}

// ───────────── the rank batch and its prompt ─────────────

export interface RankTaskInput {
  taskId: string;
  listType: FarListType;
  text: string;
  projects?: string[];
  notesMarkdown?: string;
  theirs: boolean;           // OpenClaw added it and he has not approved it
  fingerprint: string;
}

export interface RankBatch {
  /** alias (t1…t30) → task id. The reply is read through this map only: ids are never sent. */
  aliases: Record<string, string>;
  tasks: (RankTaskInput & { alias: string })[];
}

export function buildRankBatch(tasks: RankTaskInput[]): RankBatch {
  const picked = tasks.slice(0, RANK_BATCH_SIZE).map((t, i) => ({ ...t, alias: `t${i + 1}` }));
  return { aliases: Object.fromEntries(picked.map((t) => [t.alias, t.taskId])), tasks: picked };
}

export interface RankAnchor { title: string; score: number }

/** Up to 12 placed tasks spread evenly from the highest score to the lowest, so a new batch stays on the same scale. */
export function pickAnchors(file: FarSideFile, titlesById: ReadonlyMap<string, string>): RankAnchor[] {
  const keys = assignedSliceKeys(file);
  const placed = Object.entries(file.places)
    .filter(([id, p]) => titlesById.has(id) && keys.has(p.slice))
    .map(([id, p]) => ({ title: titlesById.get(id)!, score: p.score, id }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  if (placed.length <= ANCHOR_COUNT) return placed.map(({ title, score }) => ({ title, score }));
  const picks = new Set<number>();
  for (let i = 0; i < ANCHOR_COUNT; i++) picks.add(Math.round((i * (placed.length - 1)) / (ANCHOR_COUNT - 1)));
  return [...picks].sort((a, b) => a - b).map((i) => ({ title: placed[i].title, score: placed[i].score }));
}

export interface RankContext {
  now: Date;
  focus: string;
  notNow: string;
  forAgents: string;
  slices: FarSlice[];
  anchors: RankAnchor[];
  currentRanks: Record<string, number>;   // 0-based position in his Current queue for the task's list
}

function notesHead(notes: string | undefined): string {
  const flat = oneLine(notes ?? '');
  return flat.length > RANK_NOTES_CHARS ? `${flat.slice(0, RANK_NOTES_CHARS)}…` : flat;
}

function compassBlock(ctx: Pick<RankContext, 'focus' | 'notNow' | 'forAgents'>): string {
  const part = (title: string, text: string) => (text.trim() ? `${title}:\n${clip(text.trim(), COMPASS_CHARS)}\n` : '');
  const body = part('Focus (his ranked bets for this period)', ctx.focus)
    + part('Not now (what he decided to leave for later)', ctx.notNow)
    + part('For agents (his guidance for agents in this period)', ctx.forAgents);
  return body ? `His short-term compass:\n${body}` : 'His short-term compass could not be read; judge from his tasks and the slices.\n';
}

const taskLine = (t: RankTaskInput & { alias: string }, ranks: Record<string, number>, extra: Record<string, unknown> = {}) => JSON.stringify({
  id: t.alias,
  list: t.listType === 'have-to-do' ? 'have-to-do (an obligation)' : 'want-to-do',
  task: t.text,
  ...(t.projects?.length ? { project: t.projects.join(', ') } : {}),
  ...(t.theirs ? { added: 'by OpenClaw, not yet approved by him' } : {}),
  ...(own(ranks, t.taskId) ? { queue: ranks[t.taskId] + 1 } : {}),
  ...extra,
  ...(t.notesMarkdown?.trim() ? { notes: notesHead(t.notesMarkdown) } : {}),
});

export function buildRankPrompt(batch: RankBatch, ctx: RankContext): string {
  const slices = ctx.slices.filter(sliceAssigned);
  const sliceLines = slices.map((s) => `- "${s.key}": ${s.name}. ${oneLine(s.about)}`);
  const anchorLines = ctx.anchors.map((a) => `- ${Math.round(a.score)}: ${oneLine(a.title)}`);
  return `Agentic Journal is ranking Adamya's open tasks that have no deadline, for the far side of his home page.

Judge from the text below only. Use no tools: no browsing, no searching, no reading email, Canvas, files or sessions, no commands. Change nothing anywhere and message no one. Your reply is the only thing you produce.

Score each task from 0 to 100 for the PAYOFF OF DOING IT NOW for this person, given his compass: what moves his Focus bets most for the least effort, what expires or gets worse if it waits, what unblocks other things. Score Recharge tasks for what keeps him sane and fulfilled; do not mark them down for not being work. This is one ranking across his whole life, not a schedule: no dates, no time slots. Use the full range from 0 to 100, and keep to the scale of the already-ranked tasks below.

Put each task in exactly one slice, by its key:
${sliceLines.join('\n')}

${compassBlock(ctx)}${anchorLines.length ? `
Already ranked, for calibration (score: task):
${anchorLines.join('\n')}
` : ''}
Now: ${localDay(ctx.now)}
Tasks, one JSON object per line (id; list: an obligation he has to do, or something he wants to do; the task; its project; whether OpenClaw added it; queue: his own position for it in his Current queue, when he gave it one; the start of the notes):
${batch.tasks.map((t) => taskLine(t, ctx.currentRanks)).join('\n')}

For each task: "s" is the score (0-100), "slice" one key from the list above, "why" at most ${RANK_WHY_MAX} characters in plain words, with no ids.
Reply with ONLY one JSON object, no prose, no code fence, with one key for every id above:
{"t1":{"s":72,"slice":"career","why":"<one line>"},"t2":{"s":15,"slice":"life","why":"<one line>"}}`;
}

// ───────────── the reply ─────────────

export interface RankReplyItem { score: number; slice: string; why: string }

export interface RankReplyCheck {
  /** By task id (mapped back through the aliases). */
  places: Map<string, RankReplyItem>;
  problems: string[];
}

/**
 * Reads OpenClaw's reply item by item: unknown aliases are dropped; a score that is not a number, or a slice that
 * is not an assigned key, leaves that task without a place. Scores are clamped to 0-100.
 */
export function validateRankReply(raw: unknown, aliases: Record<string, string>, sliceKeys: Iterable<string>): RankReplyCheck {
  const keys = new Set(sliceKeys);
  const places = new Map<string, RankReplyItem>();
  const problems: string[] = [];
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!obj) problems.push('reply was not a JSON object');
  for (const [key, value] of Object.entries(obj ?? {})) {
    const alias = key.trim().toLowerCase();
    const taskId = own(aliases, alias) ? aliases[alias] : undefined;
    if (!taskId) { problems.push(`unknown id ${clip(key, 20)}`); continue; }
    const item = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
    const rawScore = item?.s ?? item?.score;
    const n = typeof rawScore === 'number' ? rawScore : typeof rawScore === 'string' && rawScore.trim() ? Number(rawScore) : NaN;
    if (!Number.isFinite(n)) { problems.push(`${alias}: score ${clip(String(rawScore ?? 'missing'), 20)}`); continue; }
    const slice = typeof item!.slice === 'string' ? item!.slice.trim() : '';
    if (!keys.has(slice)) { problems.push(`${alias}: slice ${clip(slice || 'missing', 30)}`); continue; }
    const why = typeof item!.why === 'string' ? clip(oneLine(item!.why), RANK_WHY_MAX) : '';
    places.set(taskId, { score: Math.min(100, Math.max(0, n)), slice, why });
  }
  return { places, problems };
}

/**
 * Writes a batch's outcome. Only tasks whose fingerprint is still the one that was sent are touched: one edited or
 * gone meanwhile is left for the next batch. A task sent and not placed counts a failure; a place resets them.
 */
export function applyRankOutcome(
  file: FarSideFile,
  batchTasks: { taskId: string; fingerprint: string }[],
  check: Pick<RankReplyCheck, 'places'>,
  fingerprintNow: (taskId: string) => string | null,
  now: Date
): { placed: number; failed: number } {
  const at = now.toISOString();
  let placed = 0, failed = 0;
  for (const { taskId, fingerprint } of batchTasks) {
    if (fingerprintNow(taskId) !== fingerprint) continue;
    const item = check.places.get(taskId);
    if (item) {
      file.places[taskId] = { ...item, fingerprint, at };
      delete file.rankFailures[taskId];
      placed += 1;
    } else {
      file.rankFailures[taskId] = (file.rankFailures[taskId] ?? 0) + 1;
      failed += 1;
    }
  }
  return { placed, failed };
}

// ───────────── the head: a strict order for the top ─────────────

/** The first HEAD_SIZE placed tasks by score (ties in the view's order). */
export function headCandidates(view: FarSideView): string[] {
  return view.tasks
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.placed)
    .sort((a, b) => (b.t.score ?? 0) - (a.t.score ?? 0) || a.i - b.i)
    .slice(0, HEAD_SIZE)
    .map(({ t }) => t.id);
}

/** A stable key for the membership of the top (not its order). */
export const headKey = (ids: string[]) => [...ids].sort().join(',');

export interface HeadTaskInput extends Omit<RankTaskInput, 'fingerprint'> {
  score: number;
  slice: string;
}

export interface HeadBatch {
  /** alias (h1…h40) → task id, in the order they were sent (the previous order). */
  aliases: Record<string, string>;
  tasks: (HeadTaskInput & { alias: string })[];
}

export function buildHeadBatch(tasks: HeadTaskInput[]): HeadBatch {
  const picked = tasks.slice(0, HEAD_SIZE).map((t, i) => ({ ...t, alias: `h${i + 1}` }));
  return { aliases: Object.fromEntries(picked.map((t) => [t.alias, t.taskId])), tasks: picked };
}

export function buildHeadPrompt(batch: HeadBatch, ctx: Omit<RankContext, 'anchors'>): string {
  const names = new Map(ctx.slices.map((s) => [s.key, s.name]));
  const lines = batch.tasks.map((t) => taskLine(
    { ...t, fingerprint: '' }, ctx.currentRanks, { score: Math.round(t.score), slice: names.get(t.slice) ?? t.slice }
  ));
  return `Agentic Journal is ordering the top of Adamya's ranking of his open tasks that have no deadline, for the far side of his home page.

Judge from the text below only. Use no tools: no browsing, no searching, no reading email, Canvas, files or sessions, no commands. Change nothing anywhere and message no one. Your reply is the only thing you produce.

These are the ${batch.tasks.length} tasks with the highest payoff of doing them now, each with the score it was given on its own. Return these in strict order, best payoff now first: what moves his Focus bets most for the least effort, what expires or gets worse if it waits, what unblocks other things; Recharge tasks count for what keeps him sane. It is one ranking across his whole life, not a schedule.

${compassBlock(ctx)}
Now: ${localDay(ctx.now)}
Tasks, one JSON object per line (id; list; the task; its project; whether OpenClaw added it; queue: his own position in his Current queue; score and slice as ranked; the start of the notes):
${lines.join('\n')}

Reply with ONLY one JSON object, no prose, no code fence, listing every id above exactly once:
{"order":["h3","h1","h2"]}`;
}

/**
 * The order OpenClaw gave, as task ids: unknown and repeated aliases are dropped, and tasks it left out follow in
 * their previous order. `usable` is false when it named none of the tasks.
 */
export function validateHeadReply(raw: unknown, aliases: Record<string, string>): { order: string[]; usable: boolean; problems: string[] } {
  const problems: string[] = [];
  const list = Array.isArray(raw) ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { order?: unknown }).order) ? (raw as { order: unknown[] }).order
    : null;
  if (!list) problems.push('reply had no "order" list');
  const order: string[] = [];
  const seen = new Set<string>();
  for (const item of list ?? []) {
    const alias = typeof item === 'string' ? item.trim().toLowerCase() : '';
    const taskId = own(aliases, alias) ? aliases[alias] : undefined;
    if (!taskId) { problems.push(`unknown id ${clip(String(item), 20)}`); continue; }
    if (seen.has(taskId)) { problems.push(`${alias} given twice`); continue; }
    seen.add(taskId);
    order.push(taskId);
  }
  const usable = order.length > 0;
  const left = Object.values(aliases).filter((id) => !seen.has(id));
  if (usable && left.length) problems.push(`${left.length} left out`);
  return { order: [...order, ...left], usable, problems };
}

export function applyHeadOrder(file: FarSideFile, orderedIds: string[], key: string): void {
  file.head = [...new Set(orderedIds)];
  file.meta.headKey = key;
}

// ───────────── pacing ─────────────

export type RankDecision = 'disabled' | 'running' | 'paced' | 'limit' | 'quiet' | 'idle' | 'rank' | 'head';

export interface RankPacingInput {
  now: Date;
  disabled: boolean;
  running: boolean;              // a rank turn is in flight in this process
  runs: FarSideFile['meta']['rankRuns'];
  candidates: number;
  headDue: boolean;
  unlimited?: boolean;           // the one-time pass: no pace, no daily limit, no quiet hours
}

/** Whether to send a turn now: one at a time, at most one per 10 minutes and 12 a day, never at night. */
export function decideRankRun(input: RankPacingInput): RankDecision {
  if (input.disabled) return 'disabled';
  if (input.running) return 'running';
  if (!input.unlimited) {
    if (quietHours(input.now)) return 'quiet';
    const t = input.now.getTime();
    if (input.runs?.lastAt && t - Date.parse(input.runs.lastAt) < RANK_PACE_MS) return 'paced';
    if (input.runs?.day === localDay(input.now) && input.runs.count >= RANK_DAILY_LIMIT) return 'limit';
  }
  if (input.candidates > 0) return 'rank';
  if (input.headDue) return 'head';
  return 'idle';
}

/**
 * A task rests after RANK_FAILURE_LIMIT failed turns until the day changes: on a day with no turn yet, resting tasks
 * get another try. Returns true when any did.
 */
export function restOver(file: FarSideFile, now: Date): boolean {
  if (file.meta.rankRuns?.day === localDay(now)) return false;
  let changed = false;
  for (const [id, n] of Object.entries(file.rankFailures)) {
    if (n >= RANK_FAILURE_LIMIT) { delete file.rankFailures[id]; changed = true; }
  }
  return changed;
}

/** Records a turn starting now. A turn of the one-time pass sets the pace but does not count toward the daily limit. */
export function countRankRun(file: FarSideFile, now: Date, unlimited = false): void {
  restOver(file, now);
  const day = localDay(now);
  const prev = file.meta.rankRuns;
  const count = prev?.day === day ? prev.count : 0;
  file.meta.rankRuns = { day, count: count + (unlimited ? 0 : 1), lastAt: now.toISOString() };
}
