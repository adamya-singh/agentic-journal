// <dataDir>/results/runs.json: the last app check of every result, and its last seven agent runs (newest first).
import * as fs from 'fs';
import * as path from 'path';
import { writeJsonFileAtomic } from '@/lib/backend-data';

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
