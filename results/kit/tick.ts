// The server's results tick, run after each uptime check: read every live result, save the state, and send the
// daily notice when it is due. The notice joins the last test runs (results/runs.json), so it lists what is broken in
// test. The day is recorded before the message goes, so a send that hangs is never repeated.
import { backendDataDir } from '@/lib/backend-data';
import { localDay } from '@/lib/task-work';
import { readList } from './list';
import { liveContext, runLiveChecks } from './live';
import { noticeDue, noticeMessage, sendNotice } from './notice';
import { buildReport } from './report';
import { readRuns } from './runs';
import { readState, saveState, withReadings } from './state';
import type { CronJob } from './types';

/** `crons` is the list the uptime check just read (null when the gateway could not list them). */
export async function runResultsTick(crons: CronJob[] | null, now = new Date()): Promise<void> {
  const dataDir = backendDataDir();
  const readings = runLiveChecks(liveContext(dataDir, crons, now));
  const state = withReadings(readState(dataDir), readings, now, true);
  const message = noticeDue(state, now) ? noticeMessage(buildReport(readList(), state, now, readRuns(dataDir))) : null;
  if (message) state.noticeDay = localDay(now);
  saveState(dataDir, state);
  if (message) await sendNotice(message);
}
