// The server's results tick, run after each uptime check: read every live result, save the state, pick the day's
// To review items, and send the daily notice when it is due. The notice joins the last test runs (results/runs.json),
// so it lists what is broken in test. The day is recorded before the message goes, so a send that hangs is never
// repeated. A result whose live state changed gets one line in the history (results/history.jsonl); one whose state
// stayed the same gets none.
import { backendDataDir } from '@/lib/backend-data';
import { localDay } from '@/lib/task-work';
import { sources } from '../review/sources';
import { refreshBackupReading } from './backup';
import { appendHistory, liveChanges } from './history';
import { LABELS_PATH, parseLabels } from './labels';
import { readList } from './list';
import { liveContext, runLiveChecks } from './live';
import { noticeDue, noticeMessage, sendNotice } from './notice';
import { buildReport } from './report';
import { pickReview, readReview, saveReview } from './review';
import { readRuns } from './runs';
import { readState, saveState, withReadings } from './state';
import type { CronJob, LiveContext } from './types';

/** The day's To review items, picked by the first tick of a local day; later ticks leave the file alone. */
function pickDayReview(dataDir: string, ctx: LiveContext, now: Date): void {
  const prev = readReview(dataDir);
  const sentences = new Map(readList().flatMap((area) => area.results.map((result) => [result.id, result.sentence] as const)));
  const next = pickReview(prev, sources, ctx, parseLabels(ctx.text(LABELS_PATH)), sentences, now);
  if (next !== prev) saveReview(dataDir, next);
}

/** `crons` is the list the uptime check just read (null when the gateway could not list them). */
export async function runResultsTick(crons: CronJob[] | null, now = new Date()): Promise<void> {
  const dataDir = backendDataDir();
  // The PC's backup is read first (at most once an hour, without blocking): live checks never wait (results/kit/backup.ts).
  await refreshBackupReading(dataDir, now);
  const ctx = liveContext(dataDir, crons, now);
  const readings = runLiveChecks(ctx);
  const previous = readState(dataDir);
  const state = withReadings(previous, readings, now, true);
  const message = noticeDue(state, now) ? noticeMessage(buildReport(readList(), state, now, readRuns(dataDir))) : null;
  if (message) state.noticeDay = localDay(now);
  saveState(dataDir, state);
  appendHistory(dataDir, liveChanges(previous, state));
  // A review that fails to pick must not cost the day's notice, whose day is already saved.
  try {
    pickDayReview(dataDir, ctx, now);
  } catch (error) {
    console.error('Results review pick failed:', error instanceof Error ? error.message : error);
  }
  if (message) await sendNotice(message);
}
