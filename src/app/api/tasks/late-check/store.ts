// OpenClaw's checks on overdue tasks, kept in tasks/late-checks.json until Adamya accepts or declines the proposal,
// so it survives a reload. Only the Next server writes this file, and every read-modify-write below is synchronous,
// so writes cannot interleave.
import * as fs from 'fs';
import * as path from 'path';
import type { ListType } from '@/lib/types';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import type { LateProposal, LateRuns } from '@/lib/late-check';

export type LateCheckStatus = 'thinking' | 'proposed' | 'failed' | 'accepted' | 'declined';

export interface LateCheckRecord {
  id: string;
  taskId: string;
  listType: ListType;
  title: string;
  short: string;
  due: string;            // ISO: the due the task had when checked
  auto: boolean;          // started by the automatic runner, not his button
  status: LateCheckStatus;
  proposal?: LateProposal;
  error?: string;
  sessionKey: string;     // new for every turn, so a late answer to an earlier turn is ignored
  createdAt: string;
  updatedAt: string;
  receipt?: string;       // what accepting did, one line
}

export interface LateChecksFile {
  version: 1;
  records: LateCheckRecord[];
  meta: { runs: LateRuns };
}

export const OPEN_LATE_STATUSES: LateCheckStatus[] = ['thinking', 'proposed', 'failed'];
export const LATE_THINKING_TIMEOUT_MS = 12 * 60_000;
const KEEP_CLOSED_MS = 30 * 864e5;

export function lateChecksFilePath(): string {
  return path.join(tasksDataDir(), 'late-checks.json');
}

function empty(): LateChecksFile {
  return { version: 1, records: [], meta: { runs: null } };
}

export function readLateChecks(): LateChecksFile {
  const file = lateChecksFilePath();
  if (!fs.existsSync(file)) return empty();
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<LateChecksFile>;
    return {
      version: 1,
      records: Array.isArray(data.records) ? data.records : [],
      meta: { runs: data.meta?.runs ?? null },
    };
  } catch {
    return empty();
  }
}

/** Reads, lets `fn` change the file, expires stuck turns, prunes old closed records, writes. */
export function mutateLateChecks<T>(fn: (data: LateChecksFile) => T, now = new Date()): T {
  const data = readLateChecks();
  const result = fn(data);
  data.records = prune(expireStale(data.records, now), now);
  writeJsonFileAtomic(lateChecksFilePath(), data);
  return result;
}

export const isOpenLate = (r: LateCheckRecord) => OPEN_LATE_STATUSES.includes(r.status);

function isStale(record: LateCheckRecord, now: Date): boolean {
  return record.status === 'thinking' && now.getTime() - Date.parse(record.updatedAt) > LATE_THINKING_TIMEOUT_MS;
}

/** A turn that never came back (server restart, hung CLI) becomes a failed one he can retry. */
export function expireStale(records: LateCheckRecord[], now: Date): LateCheckRecord[] {
  return records.map((r) => (isStale(r, now)
    ? { ...r, status: 'failed', error: 'OpenClaw didn’t answer in time.', updatedAt: now.toISOString() }
    : r));
}

function prune(records: LateCheckRecord[], now: Date): LateCheckRecord[] {
  return records.filter((r) => isOpenLate(r) || now.getTime() - Date.parse(r.updatedAt) < KEEP_CLOSED_MS);
}

/** Every record, with stuck turns expired first (written back when one was). */
export function readLateRecords(now = new Date()): LateCheckRecord[] {
  if (readLateChecks().records.some((r) => isStale(r, now))) mutateLateChecks(() => undefined, now);
  return readLateChecks().records;
}

/** Open checks, plus ones closed in the last `recentMs` (so the page can show what accepting did), oldest first. */
export function readVisibleLateChecks(now = new Date(), recentMs = 60_000): LateCheckRecord[] {
  return readLateRecords(now)
    .filter((r) => isOpenLate(r) || now.getTime() - Date.parse(r.updatedAt) <= recentMs)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Changes one record by id; null when there is no such record. */
export function updateLateCheck(id: string, fn: (record: LateCheckRecord) => LateCheckRecord, now = new Date()): LateCheckRecord | null {
  return mutateLateChecks((data) => {
    const index = data.records.findIndex((r) => r.id === id);
    if (index < 0) return null;
    data.records[index] = fn(data.records[index]);
    return data.records[index];
  }, now);
}
