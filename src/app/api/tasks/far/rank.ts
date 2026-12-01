// Runs the far side's ranking (src/lib/far-side/rank.ts): 30 tasks to one OpenClaw turn with no tools, then one turn
// that puts the top 40 in a strict order. One turn at a time, at most one per 10 minutes and 12 a day, never
// 23:00–08:00; the one-time pass (`rankAll`, scripts/far-side.ts rank-all) skips the pace, the cap and the night.
// The turn reads nothing and changes nothing, so it does not wait for OpenClaw's browser; its session key is
// cron-prefixed so the deploy queue does not count it as a chat. FAR_RANK_DISABLED=1 turns it off. Without the
// OpenClaw CLI it does nothing. `loadFarSide` is the far side as the page sees it.
import fs from 'node:fs';
import path from 'node:path';
import type { Task } from '@/lib/types';
import { tasksDataDir } from '@/lib/backend-data';
import { taskFingerprint } from '@/lib/brief-agent';
import { extractJsonObject } from '@/lib/done-at';
import { runOpenClawAgentTurn } from '@/lib/openclaw-agent';
import { isOpenClawCliAvailable } from '@/lib/openclaw-cron';
import { readShortTermCompass } from '@/lib/compass/read';
import { readWantTracks, type WantTrack } from '@/lib/want-tracks';
import { assignedSliceKeys, buildFarSide, farDomain, type FarDomainEntry } from '@/lib/far-side/build';
import {
  applyCompassChange,
  applyHeadOrder,
  applyRankOutcome,
  buildHeadBatch,
  buildHeadPrompt,
  buildRankBatch,
  buildRankPrompt,
  countRankRun,
  decideRankRun,
  headCandidates,
  headKey,
  pickAnchors,
  rankCandidates,
  restOver,
  validateHeadReply,
  validateRankReply,
  RANK_TURN_TIMEOUT_MS,
  type RankDecision,
} from '@/lib/far-side/rank';
import { mutateFarSide, pruneFarSideData, readFarSide } from '@/lib/far-side/store';
import type { FarSideFile, FarSideView } from '@/lib/far-side/types';
import { readCurrentTaskIds } from '../current/current-store-utils';
import { readGeneralTasks } from '../today/today-store-utils';

export const farRankDisabled = () => process.env.FAR_RANK_DISABLED === '1';

export interface FarCompass {
  period: string | null;
  focus: string;
  notNow: string;
  forAgents: string;
}

export interface FarRankDeps {
  available: () => boolean;
  turn: (input: { message: string; sessionKey: string; timeoutMs: number }) => Promise<string>;
  compass: () => FarCompass;
}

const NO_COMPASS: FarCompass = { period: null, focus: '', notNow: '', forAgents: '' };

export const cliDeps: FarRankDeps = {
  available: isOpenClawCliAvailable,
  turn: (input) => runOpenClawAgentTurn(input),
  compass: () => {
    try {
      const c = readShortTermCompass();
      if (!c.available) return NO_COMPASS;
      return { period: c.period?.id ?? null, focus: c.sections.Focus ?? '', notNow: c.sections['Not now'] ?? '', forAgents: c.forAgents };
    } catch {
      return NO_COMPASS;
    }
  },
};

const STATE = Symbol.for('agentic-journal.far-rank');
function state(): { running: boolean } {
  const g = globalThis as { [STATE]?: { running: boolean } };
  return (g[STATE] ??= { running: false });
}

export const farRankSessionKey = (now: Date) => `agent:main:cron:journal-far-rank-${now.getTime()}`;

// ───────────── reading the tasks ─────────────

/** The sections under the sun with the projects tasks/want-tracks.json lists for each (as the Horizon loads them). */
function loadWantTracks(): WantTrack[] {
  try {
    return readWantTracks(JSON.parse(fs.readFileSync(path.join(tasksDataDir(), 'want-tracks.json'), 'utf-8')));
  } catch {
    return readWantTracks(null);
  }
}

/** His Current-queue position for each task, 0 = first, within the task's own list. Read only: nothing is written. */
function loadCurrentRanks(): Record<string, number> {
  const ranks: Record<string, number> = {};
  for (const listType of ['have-to-do', 'want-to-do'] as const) {
    readCurrentTaskIds(listType).forEach((id, i) => { if (!(id in ranks)) ranks[id] = i; });
  }
  return ranks;
}

const readList = (listType: 'have-to-do' | 'want-to-do'): Task[] => {
  const tasks = readGeneralTasks(listType).tasks;
  return Array.isArray(tasks) ? tasks : [];
};

interface Loaded {
  haveToDo: Task[];
  wantToDo: Task[];
  domain: FarDomainEntry[];
  fingerprints: Map<string, string>;
  openIds: Set<string>;
  currentRanks: Record<string, number>;
  wantTracks: WantTrack[];
}

function loadTasks(): Loaded {
  const haveToDo = readList('have-to-do');
  const wantToDo = readList('want-to-do');
  const domain = farDomain(haveToDo, wantToDo);
  const openIds = new Set<string>();
  const walk = (list: Task[]) => list.forEach((t) => { if (!t.completed) openIds.add(t.id); if (t.childTasks?.length) walk(t.childTasks); });
  walk(haveToDo);
  walk(wantToDo);
  return {
    haveToDo, wantToDo, domain, openIds,
    fingerprints: new Map(domain.map((e) => [e.task.id, taskFingerprint(e.task)])),
    currentRanks: loadCurrentRanks(),
    wantTracks: loadWantTracks(),
  };
}

const viewOf = (loaded: Loaded, file: FarSideFile, now: Date) => buildFarSide({
  haveToDo: loaded.haveToDo, wantToDo: loaded.wantToDo, file, currentRanks: loaded.currentRanks, wantTracks: loaded.wantTracks, now,
});

/** The far side as the page sees it: slices, and every no-deadline task in ranking order. */
export function loadFarSide(now = new Date()): FarSideView {
  return viewOf(loadTasks(), readFarSide(), now);
}

// ───────────── one turn ─────────────

export interface FarRankResult {
  decision: RankDecision | 'no-cli' | 'ranked' | 'ordered' | 'failed';
  kind?: 'rank' | 'head';
  sent?: number;
  placed?: number;
  failed?: number;
  problems?: string[];
}

const theirs = (file: FarSideFile, id: string) => file.origin[id]?.by === 'openclaw' && !file.origin[id]?.approvedAt;

/** Sends one rank or head turn when one is due. Never throws; safe to call on every tick. */
export async function runFarRankIfDue(now = new Date(), deps: FarRankDeps = cliDeps, opts: { unlimited?: boolean } = {}): Promise<FarRankResult> {
  const s = state();
  const unlimited = !!opts.unlimited;
  let mine = false;
  try {
    if (farRankDisabled()) return { decision: 'disabled' };
    if (!deps.available()) return { decision: 'no-cli' };
    // The cheap reasons first: the task lists are read only when a turn could go.
    const pacing = { now, disabled: false, running: s.running, unlimited };
    const early = decideRankRun({ ...pacing, runs: readFarSide().meta.rankRuns, candidates: 1, headDue: false });
    if (early !== 'rank') return { decision: early };

    let compass = NO_COMPASS;
    try { compass = deps.compass(); } catch { /* ranked without it */ }
    const loaded = loadTasks();
    // Gone tasks are forgotten, and a new compass period marks every place stale, before anything is counted.
    // Resting tasks get another try on a new day. Written only when something changed.
    const settle = (d: FarSideFile) => {
      const pruned = pruneFarSideData(d, loaded.openIds);
      const newPeriod = applyCompassChange(d, compass.period);
      const rested = restOver(d, now);
      return pruned > 0 || newPeriod || rested;
    };
    let file = readFarSide();
    const probe = structuredClone(file);
    if (settle(probe) || probe.head.length !== file.head.length || Object.keys(probe.rankFailures).length !== Object.keys(file.rankFailures).length) {
      file = mutateFarSide((d) => { settle(d); return d; });
    }
    const candidates = rankCandidates(loaded.domain, file, loaded.fingerprints, compass.period, now);
    const view = viewOf(loaded, file, now);
    const top = headCandidates(view);
    const key = headKey(top);
    let headDue = candidates.length === 0 && key !== file.meta.headKey;
    if (headDue && top.length < 2) {
      // Nothing to order: a top of one is its own order.
      mutateFarSide((d) => applyHeadOrder(d, top, key));
      headDue = false;
    }
    const decision = decideRankRun({ ...pacing, runs: file.meta.rankRuns, candidates: candidates.length, headDue });
    if (decision !== 'rank' && decision !== 'head') return { decision };

    s.running = mine = true;
    // Counted when it starts, so a turn that dies with the server still paces the next one.
    mutateFarSide((d) => countRankRun(d, now, unlimited));
    const ctx = {
      now, focus: compass.focus, notNow: compass.notNow, forAgents: compass.forAgents,
      slices: file.slices, currentRanks: loaded.currentRanks,
    };
    const byId = new Map(loaded.domain.map((e) => [e.task.id, e]));
    const input = (id: string) => {
      const { task, listType } = byId.get(id)!;
      return { taskId: id, listType, text: task.text, projects: task.projects, notesMarkdown: task.notesMarkdown, theirs: theirs(file, id) };
    };

    if (decision === 'rank') {
      const batch = buildRankBatch(candidates.map((e) => ({ ...input(e.task.id), fingerprint: loaded.fingerprints.get(e.task.id)! })));
      const inBatch = new Set(batch.tasks.map((t) => t.taskId));
      const titles = new Map(loaded.domain.filter((e) => !inBatch.has(e.task.id)).map((e) => [e.task.id, e.task.text]));
      const message = buildRankPrompt(batch, { ...ctx, anchors: pickAnchors(file, titles) });
      const { raw, turnError } = await ask(deps, message, now);
      const check = validateRankReply(raw, batch.aliases, assignedSliceKeys(file));
      if (!turnError && check.problems.length) console.warn('Far rank: reply problems:', check.problems.slice(0, 10).join('; '));
      // The tasks as they are now: one edited or gone while the turn ran is left for the next batch.
      const after = loadTasks().fingerprints;
      const outcome = mutateFarSide((d) => applyRankOutcome(d, batch.tasks, check, (id) => after.get(id) ?? null, now));
      return {
        decision: turnError || outcome.placed === 0 ? 'failed' : 'ranked', kind: 'rank', sent: batch.tasks.length, ...outcome,
        problems: turnError ? [turnError] : check.problems,
      };
    }

    const batch = buildHeadBatch(top.map((id) => ({ ...input(id), score: file.places[id].score, slice: file.places[id].slice })));
    const { raw, turnError } = await ask(deps, buildHeadPrompt(batch, ctx), now);
    const check = validateHeadReply(raw, batch.aliases);
    if (turnError || !check.usable) {
      return { decision: 'failed', kind: 'head', sent: batch.tasks.length, placed: 0, problems: turnError ? [turnError] : check.problems };
    }
    if (check.problems.length) console.warn('Far rank: head reply problems:', check.problems.slice(0, 10).join('; '));
    mutateFarSide((d) => applyHeadOrder(d, check.order, key));
    return { decision: 'ordered', kind: 'head', sent: batch.tasks.length, placed: check.order.length, problems: check.problems };
  } catch (error) {
    console.error('Far rank failed:', error);
    return { decision: 'failed', problems: [error instanceof Error ? error.message : String(error)] };
  } finally {
    if (mine) s.running = false;
  }
}

async function ask(deps: FarRankDeps, message: string, now: Date): Promise<{ raw: unknown; turnError: string | null }> {
  try {
    return { raw: extractJsonObject(await deps.turn({ message, sessionKey: farRankSessionKey(now), timeoutMs: RANK_TURN_TIMEOUT_MS })), turnError: null };
  } catch (error) {
    const turnError = error instanceof Error ? error.message : String(error);
    console.error('Far rank: OpenClaw turn failed:', turnError);
    return { raw: null, turnError };
  }
}

// ───────────── the one-time pass ─────────────

export const RANK_ALL_MAX_TURNS = 40;
export const RANK_ALL_MAX_FAILED_IN_A_ROW = 3;

export interface RankAllTotals {
  turns: number;
  rankTurns: number;
  headTurns: number;
  placed: number;
  failedTurns: number;
  stopped: 'idle' | 'max-turns' | 'failures' | Exclude<FarRankResult['decision'], 'ranked' | 'ordered' | 'failed' | 'idle'>;
  last: FarRankResult | null;
}

/**
 * Ranks everything now: rank turns until nothing is left, then one head turn. Stops after 40 turns, after 3 failed
 * turns in a row, or when a turn cannot go at all (switched off, no CLI, another turn in flight).
 */
export async function rankAll(deps: FarRankDeps = cliDeps, onProgress?: (result: FarRankResult, totals: RankAllTotals) => void): Promise<RankAllTotals> {
  const totals: RankAllTotals = { turns: 0, rankTurns: 0, headTurns: 0, placed: 0, failedTurns: 0, stopped: 'idle', last: null };
  let failedInARow = 0;
  for (;;) {
    if (totals.turns >= RANK_ALL_MAX_TURNS) { totals.stopped = 'max-turns'; break; }
    const result = await runFarRankIfDue(new Date(), deps, { unlimited: true });
    totals.last = result;
    if (result.decision !== 'ranked' && result.decision !== 'ordered' && result.decision !== 'failed') {
      totals.stopped = result.decision === 'idle' ? 'idle' : result.decision;
      break;
    }
    totals.turns += 1;
    if (result.kind === 'head') totals.headTurns += 1; else totals.rankTurns += 1;
    if (result.decision === 'ranked') totals.placed += result.placed ?? 0;
    if (result.decision === 'failed') {
      totals.failedTurns += 1;
      failedInARow += 1;
    } else failedInARow = 0;
    onProgress?.(result, totals);
    if (failedInARow >= RANK_ALL_MAX_FAILED_IN_A_ROW) { totals.stopped = 'failures'; break; }
  }
  return totals;
}
