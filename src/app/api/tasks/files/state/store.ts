// What he filled in on the pages OpenClaw made for a task (lib/task-page.ts), in tasks/page-state.json, keyed by
// task id and then by the page's `file` block id. Kept apart from the page's file, so OpenClaw rewriting the page
// never wipes his answers. A page block taken off the work (or a task let go) leaves its state here; a task merged
// into another still has its pages' states read under the task it became (by the same block id). Only the Next
// server writes the file and each read-modify-write below is synchronous, so writes cannot interleave.
// Beside each task's states, under "layouts", is the arrangement he dragged the page's boxes into (journal.box):
// a page's state written by OpenClaw never touches it, and moving a box never counts as a new version of his state.
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { nextPageState, readPageStateRecord, type PageStateRecord, type PageWriter } from '@/lib/task-page';
import { readPageLayout, type PageLayout } from '@/lib/task-page-live';
import { mergedInto } from '../../merge/store';

const COMMENT = 'What Adamya filled in on the pages OpenClaw made for a task (a file block of an .html file), keyed by task id, then block id.';
export const pageStateFilePath = () => path.join(tasksDataDir(), 'page-state.json');

type States = Record<string, Record<string, PageStateRecord>>;
type Layouts = Record<string, Record<string, PageLayout>>;

function readAll(): { states: States; layouts: Layouts } {
  const states: States = {};
  const layouts: Layouts = {};
  try {
    const file = JSON.parse(fs.readFileSync(pageStateFilePath(), 'utf-8')) as { states?: unknown; layouts?: unknown };
    const each = (raw: unknown, take: (taskId: string, block: string, value: unknown) => void) => {
      if (!raw || typeof raw !== 'object') return;
      for (const [taskId, pages] of Object.entries(raw as Record<string, unknown>)) {
        if (!pages || typeof pages !== 'object') continue;
        for (const [block, value] of Object.entries(pages as Record<string, unknown>)) take(taskId, block, value);
      }
    };
    each(file.states, (taskId, block, raw) => { const record = readPageStateRecord(raw); if (record) (states[taskId] ??= {})[block] = record; });
    each(file.layouts, (taskId, block, raw) => { const layout = readPageLayout(raw); if (layout) (layouts[taskId] ??= {})[block] = layout; });
  } catch { /* nothing kept yet */ }
  return { states, layouts };
}

function writeAll(all: { states: States; layouts: Layouts }): void {
  writeJsonFileAtomic(pageStateFilePath(), { _comment: COMMENT, schemaVersion: 1, states: all.states, layouts: all.layouts });
}

/** The task's pages' states: its own, and those of tasks merged into it where it has none of its own. */
function statesOf<T>(all: Record<string, Record<string, T>>, taskId: string): Record<string, T> {
  const merged = Object.keys(all).filter((id) => id !== taskId && mergedInto(id) === taskId);
  const out: Record<string, T> = {};
  for (const id of merged) Object.assign(out, all[id]);
  return Object.assign(out, all[taskId]);
}

/** What he filled in on each page of a task, by block id. */
export function readPageStates(taskId: string): Record<string, PageStateRecord> {
  return statesOf(readAll().states, taskId);
}

/** What he filled in on one page of a task, or null when nothing yet. */
export function readPageState(taskId: string, block: string): PageStateRecord | null {
  return readPageStates(taskId)[block] ?? null;
}

/** Saves a page's state (a value already read by pageStateValue) and answers the record kept. */
export function writePageState(taskId: string, block: string, value: unknown, by: PageWriter, now = new Date()): PageStateRecord {
  const all = readAll();
  const record = nextPageState(statesOf(all.states, taskId)[block] ?? null, value, by, now);
  (all.states[taskId] ??= {})[block] = record;
  writeAll(all);
  return record;
}

/** The arrangement of a page's boxes he left, or null when he has not moved any. */
export function readPageLayoutOf(taskId: string, block: string): PageLayout | null {
  return statesOf(readAll().layouts, taskId)[block] ?? null;
}

/** Keeps a page's arrangement (already read by readPageLayout); null forgets it. */
export function writePageLayout(taskId: string, block: string, layout: PageLayout | null): void {
  const all = readAll();
  const had = statesOf(all.layouts, taskId)[block];
  if (!layout && !had) return;
  if (layout) (all.layouts[taskId] ??= {})[block] = layout;
  else {
    // Forgotten under the task it is kept under now, and under any task merged into it.
    for (const [id, pages] of Object.entries(all.layouts)) if ((id === taskId || mergedInto(id) === taskId) && pages[block]) delete pages[block];
  }
  writeAll(all);
}
