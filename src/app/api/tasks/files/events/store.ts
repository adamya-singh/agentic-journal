// What he did on each page OpenClaw made (journal.tell, lib/task-page-live.ts), one log per page in
// tasks/page-events/<task>/<block>.jsonl: one event per line, each numbered on from the last (seq). Only the newest
// PAGE_EVENTS_KEPT are kept; the numbers go on counting, so a reader's cursor stays good. Readers (a page's live
// session, each task chat) keep their own cursor and read what came after it. Only the Next server writes these
// files and each write below is synchronous, so writes cannot interleave.
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir } from '@/lib/backend-data';
import { numberEvents, PAGE_EVENTS_KEPT, readEventLog, trimEventLog, type PageEvent, type PageEventIn } from '@/lib/task-page-live';

/** Room past the limit before the log is cut back to it, so it is rewritten now and then and not on every event. */
const SLACK = 200;

const safe = (name: string) => {
  const clean = name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  return clean === name ? clean : `${clean}-${createHash('sha1').update(name).digest('hex').slice(0, 8)}`;
};
export const pageEventsPath = (taskId: string, block: string) => path.join(tasksDataDir(), 'page-events', safe(taskId), `${safe(block)}.jsonl`);

/** A page's log, oldest first. */
export function readPageEvents(taskId: string, block: string): PageEvent[] {
  try { return readEventLog(fs.readFileSync(pageEventsPath(taskId, block), 'utf-8')); } catch { return []; }
}

/** The number of the newest event on a page, 0 before the first. */
export function lastPageEvent(taskId: string, block: string): number {
  const log = readPageEvents(taskId, block);
  return log.length ? log[log.length - 1]!.seq : 0;
}

/** Adds events to a page's log and answers them as kept (numbered). */
export function appendPageEvents(taskId: string, block: string, events: Array<PageEventIn & { at: string }>): PageEvent[] {
  if (!events.length) return [];
  const file = pageEventsPath(taskId, block);
  const log = readPageEvents(taskId, block);
  const added = numberEvents(log, events);
  const lines = added.map((event) => JSON.stringify(event)).join('\n') + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (log.length + added.length > PAGE_EVENTS_KEPT + SLACK) {
    // Cut back to the newest, written beside the log and moved in whole.
    const tmp = path.join(path.dirname(file), `.tmp-${path.basename(file)}-${process.pid}-${Date.now()}`);
    fs.writeFileSync(tmp, trimEventLog([...log, ...added]).map((event) => JSON.stringify(event)).join('\n') + '\n', 'utf-8');
    fs.renameSync(tmp, file);
  } else {
    // A line left torn by a crash is closed first, so the new ones are read.
    let torn = false;
    try { const size = fs.statSync(file).size; if (size > 0) { const fd = fs.openSync(file, 'r'); const last = Buffer.alloc(1); fs.readSync(fd, last, 0, 1, size - 1); fs.closeSync(fd); torn = last[0] !== 10; } } catch { /* no log yet */ }
    fs.appendFileSync(file, (torn ? '\n' : '') + lines, 'utf-8');
  }
  return added;
}
