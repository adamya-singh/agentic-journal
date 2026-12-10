// <dataDir>/results/history.jsonl: every saved test run of every result (App checks and Agent runs, also those that
// could not be checked) and every change in a live result's state, one JSON line each. Lines are only ever appended:
// runs.json keeps the latest of each, this keeps all of them, so he can see when a result started failing, on which
// commit and model. A line that is not an entry (a torn write, a hand edit) is skipped; a missing file is an empty
// history. Reading keeps what it has read and reads only the bytes appended since, so the page stays cheap for years.
import * as fs from 'fs';
import * as path from 'path';
import type { RunsFile } from './runs';
import type { ResultsState } from './state';
import type { LiveState } from './types';

export const HISTORY_PATH = 'results/history.jsonl';

/** A test run's outcome: it passed, it failed (broken), or its world could not be set up (not checked). */
export type TestOutcome = 'passed' | 'broken' | 'not-checked';

export interface HistoryEntry {
  /** A name from results/list.md. */
  result: string;
  /** An App check run, an Agent run, or a live result's state changing. */
  kind: 'app' | 'agent' | 'live';
  /** ISO: when the run was saved, or the tick that saw the live state change. */
  at: string;
  /** A test run's outcome, or the live state it changed to. */
  outcome: TestOutcome | LiveState;
  /** In plain words: why a run did not pass, or the live reading's line. */
  detail?: string;
  /** The short commit the run tested. */
  commit?: string;
  /** Agent runs: the model, its seconds and tokens over the scenario's turns, and the scenario's name. */
  model?: string;
  seconds?: number;
  tokens?: number;
  scenario?: string;
  /** Copied once from runs.json or state.json (npm run results:backfill-history), not appended when it happened. */
  backfilled?: true;
}

/** What a result's row shows of each run: one mark. */
export type HistoryMark = Pick<HistoryEntry, 'at' | 'kind' | 'outcome'>;

const KINDS = new Set(['app', 'agent', 'live']);

const historyFile = (dataDir: string) => path.join(dataDir, HISTORY_PATH);

function isEntry(value: unknown): value is HistoryEntry {
  const entry = value as HistoryEntry;
  return typeof entry?.result === 'string' && KINDS.has(entry.kind) && typeof entry.at === 'string' &&
    !Number.isNaN(Date.parse(entry.at)) && typeof entry.outcome === 'string';
}

/**
 * Appends entries, one line each, in one write. A file whose last line was cut off gets a newline first, so the new
 * lines stay whole. Never throws: a history that cannot be written must not fail a run or a tick (it says why on
 * stderr).
 */
export function appendHistory(dataDir: string, entries: HistoryEntry[]): void {
  if (entries.length === 0) return;
  const file = historyFile(dataDir);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let lead = '';
    const fd = fs.openSync(file, 'a+');
    try {
      const { size } = fs.fstatSync(fd);
      if (size > 0) {
        const last = Buffer.alloc(1);
        fs.readSync(fd, last, 0, 1, size - 1);
        if (last[0] !== 0x0a) lead = '\n';
      }
      fs.writeSync(fd, lead + entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    console.error(`results history: could not append to ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

interface Cache {
  ino: number;
  /** Bytes read so far; `rest` holds the bytes after the last newline (a line still being written). */
  offset: number;
  rest: Buffer;
  /** By result, in the order the lines were written. */
  written: Map<string, HistoryEntry[]>;
  /** By result, newest first: made when asked for, dropped when a line for it is read. */
  sorted: Map<string, HistoryEntry[]>;
}

const caches = new Map<string, Cache>();

/** The cache of the file, brought up to date by reading only the bytes appended since the last read. */
function load(dataDir: string): Cache {
  const file = historyFile(dataDir);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    caches.delete(file);
    return { ino: 0, offset: 0, rest: Buffer.alloc(0), written: new Map(), sorted: new Map() };
  }
  let cache = caches.get(file);
  // The file is only appended to: one that got shorter, or was replaced, is read again from the start.
  if (!cache || cache.ino !== stat.ino || stat.size < cache.offset) {
    cache = { ino: stat.ino, offset: 0, rest: Buffer.alloc(0), written: new Map(), sorted: new Map() };
    caches.set(file, cache);
  }
  if (stat.size <= cache.offset) return cache;
  let added: Buffer;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      added = Buffer.alloc(stat.size - cache.offset);
      added = added.subarray(0, fs.readSync(fd, added, 0, added.length, cache.offset));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return cache;
  }
  const bytes = Buffer.concat([cache.rest, added]);
  const end = bytes.lastIndexOf(0x0a);
  cache.offset += added.length;
  cache.rest = Buffer.from(end < 0 ? bytes : bytes.subarray(end + 1));
  if (end < 0) return cache;
  for (const line of bytes.subarray(0, end).toString('utf-8').split('\n')) {
    if (!line.trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isEntry(entry)) continue;
    const list = cache.written.get(entry.result);
    if (list) list.push(entry);
    else cache.written.set(entry.result, [entry]);
    cache.sorted.delete(entry.result);
  }
  return cache;
}

/** One result's entries, newest first; of two at the same time, the one written later first. */
function newestFirst(cache: Cache, result: string): HistoryEntry[] {
  let list = cache.sorted.get(result);
  if (!list) {
    list = [...(cache.written.get(result) ?? [])].reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    cache.sorted.set(result, list);
  }
  return list;
}

/** Every entry of every result, by result, newest first. */
export function readHistory(dataDir: string): Map<string, HistoryEntry[]> {
  const cache = load(dataDir);
  return new Map([...cache.written.keys()].map((result) => [result, newestFirst(cache, result)]));
}

/**
 * One result's entries, newest first: `limit` of them (1 to 200), older than `before` (ISO) when given. `more` says
 * whether older ones remain.
 */
export function resultHistory(dataDir: string, result: string, { before, limit = 50 }: { before?: string; limit?: number } = {}) {
  const all = newestFirst(load(dataDir), result);
  const cut = before ? Date.parse(before) : NaN;
  const older = Number.isNaN(cut) ? all : all.filter((entry) => Date.parse(entry.at) < cut);
  const n = Math.min(200, Math.max(1, Math.floor(limit) || 50));
  return { entries: older.slice(0, n), more: older.length > n };
}

/** The newest `n` marks of every result that has any, newest first. */
export function recentMarks(dataDir: string, n: number): Record<string, HistoryMark[]> {
  const cache = load(dataDir);
  const marks: Record<string, HistoryMark[]> = {};
  for (const result of cache.written.keys()) {
    marks[result] = newestFirst(cache, result).slice(0, n).map(({ at, kind, outcome }) => ({ at, kind, outcome }));
  }
  return marks;
}

/** A live entry for every result whose state this tick differs from the last saved one (or that had none). */
export function liveChanges(previous: ResultsState, next: ResultsState): HistoryEntry[] {
  return Object.entries(next.results).flatMap(([result, { live }]) => {
    if (!live || previous.results[result]?.live?.state === live.state) return [];
    return [{ result, kind: 'live' as const, at: live.checkedAt, outcome: live.state, detail: live.detail }];
  });
}

/**
 * The entries a history that has `existing` lacks, from what runs.json and state.json hold: every app check and agent
 * run there that is not already in it (the same result, kind and time), and the current live state of every result
 * whose history has no live entry yet. Oldest first. Running it again adds nothing.
 */
export function backfillEntries(runs: RunsFile, state: ResultsState, existing: Map<string, HistoryEntry[]>): HistoryEntry[] {
  const seen = new Set([...existing.values()].flat().map((entry) => `${entry.result}|${entry.kind}|${entry.at}`));
  const entries: HistoryEntry[] = [];
  for (const [result, app] of Object.entries(runs.app)) {
    entries.push({
      result, kind: 'app', at: app.checkedAt, outcome: app.passed ? 'passed' : 'broken',
      ...(app.passed ? {} : { detail: app.detail }), ...(app.commit ? { commit: app.commit } : {}), backfilled: true,
    });
  }
  for (const [result, list] of Object.entries(runs.agent)) {
    for (const run of list) {
      entries.push({
        result, kind: 'agent', at: run.at, outcome: run.passed ? 'passed' : 'broken', ...(run.passed ? {} : { detail: run.detail }),
        model: run.model, seconds: run.seconds, tokens: run.tokens, backfilled: true,
      });
    }
  }
  for (const [result, { live }] of Object.entries(state.results)) {
    if (!live || existing.get(result)?.some((entry) => entry.kind === 'live')) continue;
    entries.push({ result, kind: 'live', at: live.since ?? live.checkedAt, outcome: live.state, detail: live.detail, backfilled: true });
  }
  const added = new Set<string>();
  return entries
    .filter((entry) => isEntry(entry))
    .filter((entry) => {
      const key = `${entry.result}|${entry.kind}|${entry.at}`;
      if (seen.has(key) || added.has(key)) return false;
      added.add(key);
      return true;
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
