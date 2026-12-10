// <dataDir>/results/runs.json: the last app check of every result, and its last seven agent runs (newest first).
// Every saved run also goes to the append-only history beside it (results/kit/history.ts), which keeps them all.
import * as fs from 'fs';
import * as path from 'path';
import { writeJsonFileAtomic } from '@/lib/backend-data';
import { appendHistory, type TestOutcome } from './history';

/** The last app check: a prepared world, one action, the end state, no model. */
export interface SavedApp {
  passed: boolean;
  /** The plain sentence the check gave when it failed, or a short "works" line when it passed. */
  detail: string;
  checkedAt: string;
  commit: string;
}

/** One morning's agent run: a prepared world, the real agent does the job, the end state. */
export interface AgentRun {
  passed: boolean;
  detail: string;
  at: string;
  model: string;
  seconds: number;
  tokens: number;
}

export interface RunsFile {
  version: 1;
  app: Record<string, SavedApp>;
  /** By result name, newest first, seven kept. */
  agent: Record<string, AgentRun[]>;
}

export const AGENT_RUNS_KEPT = 7;

const runsPath = (dataDir: string) => path.join(dataDir, 'results', 'runs.json');

export function readRuns(dataDir: string): RunsFile {
  try {
    const file = JSON.parse(fs.readFileSync(runsPath(dataDir), 'utf-8')) as Partial<RunsFile>;
    return { version: 1, app: file.app ?? {}, agent: file.agent ?? {} };
  } catch {
    return { version: 1, app: {}, agent: {} };
  }
}

export function saveApp(dataDir: string, result: string, run: SavedApp): void {
  const runs = readRuns(dataDir);
  runs.app[result] = run;
  writeJsonFileAtomic(runsPath(dataDir), runs);
}

export function saveAgentRun(dataDir: string, result: string, run: AgentRun): void {
  const runs = readRuns(dataDir);
  runs.agent[result] = [run, ...(runs.agent[result] ?? [])].slice(0, AGENT_RUNS_KEPT);
  writeJsonFileAtomic(runsPath(dataDir), runs);
}

/** How a run of a check ended, as the runners print it. */
export type RunKind = 'works' | 'broken' | 'not checked';

const OUTCOME: Record<RunKind, TestOutcome> = { works: 'passed', broken: 'broken', 'not checked': 'not-checked' };

/** One App check run, as `npm run results:test -- --save` saves it. `detail`: why it did not pass ('' when it did). */
export interface AppOutcome { kind: RunKind; detail: string; at: string; commit: string }

/** One sentence of one Agent run, as `npm run results:agent -- --save` saves it. */
export interface AgentOutcome extends AppOutcome { model: string; seconds: number; tokens: number; scenario: string }

/**
 * Saves an App check run: to the history always, and to runs.json when it was checked (a run whose world could not be
 * set up says nothing about the result, so the last checked outcome stays the one shown).
 */
export function saveAppOutcome(dataDir: string, result: string, run: AppOutcome): void {
  const passed = run.kind === 'works';
  appendHistory(dataDir, [{ result, kind: 'app', at: run.at, outcome: OUTCOME[run.kind], ...(passed ? {} : { detail: run.detail }), commit: run.commit }]);
  if (run.kind !== 'not checked') saveApp(dataDir, result, { passed, detail: run.detail || 'works', checkedAt: run.at, commit: run.commit });
}

/** Saves one sentence of an Agent run: to the history always, and to runs.json when it was checked. */
export function saveAgentOutcome(dataDir: string, result: string, run: AgentOutcome): void {
  const passed = run.kind === 'works';
  const { model, seconds, tokens, scenario, commit } = run;
  appendHistory(dataDir, [{
    result, kind: 'agent', at: run.at, outcome: OUTCOME[run.kind], ...(passed ? {} : { detail: run.detail }), commit, model, seconds, tokens, scenario,
  }]);
  if (run.kind !== 'not checked') saveAgentRun(dataDir, result, { passed, detail: run.detail || 'works', at: run.at, model, seconds, tokens });
}
