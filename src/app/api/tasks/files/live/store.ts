// Where each page's live session stands (journal.live, lib/task-page-live.ts), in tasks/page-live.json, keyed by
// task id and then by the page's block id: which version of the page's file it was shown (so it is shown again
// when OpenClaw rewrote the page), the last of his events it was told (its cursor in the page's log) and the
// version of his state it last saw. Only the Next server writes the file, synchronously.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';

const COMMENT = 'Where the live session of each page OpenClaw made stands: the page version it was shown, the last event it was told, the state version it saw. Keyed by task id, then block id.';
export const pageLiveFilePath = () => path.join(tasksDataDir(), 'page-live.json');

export interface LiveSessionRecord {
  primed: number | null;       // the page file's mtime when its source was last told; null: never
  seen: number;                // the last event (seq) it was told
  stateRev: number | null;     // the version of his state it last saw
}

type Sessions = Record<string, Record<string, LiveSessionRecord>>;

function readAll(): Sessions {
  try {
    const stored = (JSON.parse(fs.readFileSync(pageLiveFilePath(), 'utf-8')) as { sessions?: unknown }).sessions;
    if (!stored || typeof stored !== 'object') return {};
    const out: Sessions = {};
    for (const [taskId, pages] of Object.entries(stored as Record<string, unknown>)) {
      if (!pages || typeof pages !== 'object') continue;
      for (const [block, raw] of Object.entries(pages as Record<string, unknown>)) {
        const { primed, seen, stateRev } = (raw ?? {}) as Record<string, unknown>;
        if (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 0) continue;
        (out[taskId] ??= {})[block] = { primed: typeof primed === 'number' ? primed : null, seen, stateRev: typeof stateRev === 'number' ? stateRev : null };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readLiveSession(taskId: string, block: string): LiveSessionRecord | null {
  return readAll()[taskId]?.[block] ?? null;
}

export function writeLiveSession(taskId: string, block: string, record: LiveSessionRecord): void {
  const all = readAll();
  (all[taskId] ??= {})[block] = record;
  writeJsonFileAtomic(pageLiveFilePath(), { _comment: COMMENT, schemaVersion: 1, sessions: all });
}
