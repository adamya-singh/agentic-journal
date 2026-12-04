import { findOpenClawCronJob, isOpenClawCliAvailable, runOpenClawCli } from '@/lib/openclaw-cron';

// OpenClaw's morning pass that picks the day's TensorTonic problem and writes its introduction
// (skill: agentic-journal-tensortonic-daily). Registered once at server start; like the other Journal crons, an
// existing job's prompt is never rewritten from here (bump the declaration key to change it). Ten minutes after
// LeetCode's pass, so the two never run at once.
export const TENSORTONIC_CRON_NAME = 'Agentic Journal TensorTonic Daily';
const DECLARATION_KEY = 'agentic-journal.tensortonic-daily.v1';
const MESSAGE =
  'Use the agentic-journal-tensortonic-daily skill and make exactly one morning pass: pick today\'s TensorTonic problem and write its introduction. ' +
  'Never mark the daily task done, never solve the problem, never sign in to TensorTonic. ' +
  'If the Journal is unreachable or a command fails twice, stop and report one line; never build, deploy or restart anything.';

export async function ensureTensorTonicCron() {
  if (process.env.TENSORTONIC_CRON_DISABLED === '1' || !isOpenClawCliAvailable()) return;
  const job = await findOpenClawCronJob({
    jobId: process.env.OPENCLAW_TENSORTONIC_CRON_ID,
    jobName: TENSORTONIC_CRON_NAME,
  });
  if (job) return;
  await runOpenClawCli([
    'cron',
    'add',
    '--name',
    TENSORTONIC_CRON_NAME,
    '--description',
    'Picks the TensorTonic problem where a day of practice pays most and writes a short introduction for it',
    '--declaration-key',
    DECLARATION_KEY,
    '--cron',
    '40 5 * * *',
    '--tz',
    'America/New_York',
    '--session',
    'isolated',
    '--message',
    MESSAGE,
    '--no-deliver',
    '--timeout-seconds',
    '600',
    '--json',
  ]);
}
