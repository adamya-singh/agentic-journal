// What he filled in on the pages OpenClaw made for a task (lib/task-page.ts), in tasks/page-state.json, keyed by
// task id and then by the page's `file` block id. Kept apart from the page's file, so OpenClaw rewriting the page
// never wipes his answers. A page block taken off the work (or a task let go) leaves its state here; a task merged
// into another still has its pages' states read under the task it became (by the same block id). Only the Next
// server writes the file and each read-modify-write below is synchronous, so writes cannot interleave.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { nextPageState, readPageStateRecord, type PageStateRecord, type PageWriter } from '@/lib/task-page';
import { mergedInto } from '../../merge/store';

const COMMENT = 'What Adamya filled in on the pages OpenClaw made for a task (a file block of an .html file), keyed by task id, then block id.';
export const pageStateFilePath = () => path.join(tasksDataDir(), 'page-state.json');

type States = Record<string, Record<string, PageStateRecord>>;

function readAll(): States {
  try {
    const stored = (JSON.parse(fs.readFileSync(pageStateFilePath(), 'utf-8')) as { states?: unknown }).states;
    if (!stored || typeof stored !== 'object') return {};
    const out: States = {};
    for (const [taskId, pages] of Object.entries(stored as Record<string, unknown>)) {
      if (!pages || typeof pages !== 'object') continue;
      for (const [block, raw] of Object.entries(pages as Record<string, unknown>)) {
        const record = readPageStateRecord(raw);
        if (record) (out[taskId] ??= {})[block] = record;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** The task's pages' states: its own, and those of tasks merged into it where it has none of its own. */
function statesOf(all: States, taskId: string): Record<string, PageStateRecord> {
  const merged = Object.keys(all).filter((id) => id !== taskId && mergedInto(id) === taskId);
  const out: Record<string, PageStateRecord> = {};
  for (const id of merged) Object.assign(out, all[id]);
  return Object.assign(out, all[taskId]);
}

/** What he filled in on each page of a task, by block id. */
export function readPageStates(taskId: string): Record<string, PageStateRecord> {
  return statesOf(readAll(), taskId);
}

/** What he filled in on one page of a task, or null when nothing yet. */
export function readPageState(taskId: string, block: string): PageStateRecord | null {
  return readPageStates(taskId)[block] ?? null;
}

/** Saves a page's state (a value already read by pageStateValue) and answers the record kept. */
export function writePageState(taskId: string, block: string, value: unknown, by: PageWriter, now = new Date()): PageStateRecord {
  const all = readAll();
  const record = nextPageState(statesOf(all, taskId)[block] ?? null, value, by, now);
  (all[taskId] ??= {})[block] = record;
  writeJsonFileAtomic(pageStateFilePath(), { _comment: COMMENT, schemaVersion: 1, states: all });
  return record;
}
