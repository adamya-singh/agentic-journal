// The merges that were made, in tasks/merges.json: each with both tasks as they were (so a merge can be taken
// back, and nothing either task held is lost), and where the id of a task that was folded in now leads. Only the
// Next server writes this file, synchronously.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import type { MergeRecord } from '@/lib/task-merge';

const COMMENT = 'Tasks merged into one from Sunrise, or folded into one by the Journal (`by: "rule"`): each merge with both tasks as they were, `aliases` (the id of a task that was folded in → the task it is in now), and `apart` (pairs whose merge was taken back, once their record is no longer kept: the Journal never folds them again).';
const KEPT = 60;

interface MergeFile { _comment: string; schemaVersion: 1; records: MergeRecord[]; aliases: Record<string, string>; apart: [string, string][] }

export function mergesFilePath(): string {
  return path.join(tasksDataDir(), 'merges.json');
}

function read(): MergeFile {
  const empty: MergeFile = { _comment: COMMENT, schemaVersion: 1, records: [], aliases: {}, apart: [] };
  try {
    const stored = JSON.parse(fs.readFileSync(mergesFilePath(), 'utf-8')) as Partial<MergeFile>;
    return {
      ...empty,
      records: Array.isArray(stored.records) ? stored.records : [],
      aliases: stored.aliases && typeof stored.aliases === 'object' ? stored.aliases : {},
      apart: Array.isArray(stored.apart) ? stored.apart.filter((pair): pair is [string, string] => Array.isArray(pair) && pair.length === 2) : [],
    };
  } catch {
    return empty;
  }
}

export function readMerge(id: string): MergeRecord | undefined {
  return read().records.find((record) => record.id === id);
}

/** Every merge kept, oldest first. */
export function readMerges(): MergeRecord[] {
  return read().records;
}

/**
 * Whether these two tasks were merged and he took it back (either way round): the Journal never folds them again.
 * Read from the merges kept, and from `apart` for those that are no longer kept.
 */
export function keptApart(a: string, b: string, file: Pick<MergeFile, 'records' | 'apart'> = read()): boolean {
  const pair = (x: string, y: string) => (x === a && y === b) || (x === b && y === a);
  return file.records.some((record) => record.undoneAt && pair(record.fromId, record.intoId)) || file.apart.some(([x, y]) => pair(x, y));
}

/** The merges file as it is now, for reading several things of it at once. */
export function readMergeFile(): Pick<MergeFile, 'records' | 'aliases' | 'apart'> {
  return read();
}

export function mutateMerges<T>(fn: (file: MergeFile) => T): T {
  const file = read();
  const result = fn(file);
  // A merge that was taken back still says the two are apart once its record is dropped.
  for (const dropped of file.records.slice(0, -KEPT)) {
    if (dropped.undoneAt && !keptApart(dropped.fromId, dropped.intoId, { records: [], apart: file.apart })) file.apart.push([dropped.fromId, dropped.intoId]);
  }
  file.records = file.records.slice(-KEPT);
  writeJsonFileAtomic(mergesFilePath(), { ...file, _comment: COMMENT, schemaVersion: 1 });
  return result;
}

/**
 * The task an id leads to now: itself, or the task it was folded into (and on, if that one was folded in too).
 * A chat OpenClaw began in a task that has since been merged still names the old id when it writes to the Journal.
 */
export function mergedInto(taskId: string): string {
  let aliases: Record<string, string>;
  try {
    if (!fs.existsSync(mergesFilePath())) return taskId;
    aliases = read().aliases;
  } catch {
    return taskId;
  }
  let id = taskId;
  for (let hop = 0; hop < 8 && typeof aliases[id] === 'string' && aliases[id] !== id; hop++) id = aliases[id]!;
  return id;
}
