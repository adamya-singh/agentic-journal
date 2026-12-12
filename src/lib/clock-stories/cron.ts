import { findOpenClawCronJob, isOpenClawCliAvailable, runOpenClawCli } from '../openclaw-cron.ts';

// OpenClaw writes the phone clock's stories every morning (skill: agentic-journal-clock-stories).
// Registered once at server start; like the other Journal crons, an existing job's prompt is never
// rewritten from here (bump the declaration key to change it).
export const CLOCK_STORIES_CRON_NAME = 'Agentic Journal Clock Stories';
const DECLARATION_KEY = 'agentic-journal.clock-stories.v1';
export const CLOCK_STORIES_MESSAGE = "Run the agentic-journal-clock-stories skill: write today's stories for the phone clock.";

export interface CronDeps {
  available: () => boolean;
  find: typeof findOpenClawCronJob;
  run: (args: string[]) => Promise<string>;
}
const defaults: CronDeps = { available: isOpenClawCliAvailable, find: findOpenClawCronJob, run: (args) => runOpenClawCli(args) };

export async function ensureClockStoriesCron(deps: CronDeps = defaults): Promise<'disabled' | 'exists' | 'added'> {
  if (process.env.CLOCK_STORIES_CRON_DISABLED === '1' || !deps.available()) return 'disabled';
  const job = await deps.find({ jobId: process.env.OPENCLAW_CLOCK_STORIES_CRON_ID, jobName: CLOCK_STORIES_CRON_NAME });
  if (job) return 'exists';
  await deps.run([
    'cron', 'add',
    '--name', CLOCK_STORIES_CRON_NAME,
    '--description', 'Writes the stories shown under the phone clock, one every five minutes',
    '--declaration-key', DECLARATION_KEY,
    '--cron', '30 5 * * *',
    '--tz', 'America/New_York',
    '--session', 'isolated',
    '--message', CLOCK_STORIES_MESSAGE,
    '--no-deliver',
    '--timeout-seconds', '900',
    '--json',
  ]);
  return 'added';
}
