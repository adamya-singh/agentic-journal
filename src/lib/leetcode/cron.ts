import { findOpenClawCronJob, isOpenClawCliAvailable, runOpenClawCli } from '@/lib/openclaw-cron';

// OpenClaw's morning pass that picks the day's LeetCode problem and writes its introduction
// (skill: agentic-journal-leetcode-daily). Registered once at server start; like the other Journal crons, an
// existing job's prompt is never rewritten from here (bump the declaration key to change it).
export const LEETCODE_CRON_NAME = 'Agentic Journal LeetCode Daily';
const DECLARATION_KEY = 'agentic-journal.leetcode-daily.v1';
const MESSAGE =
  'Use the agentic-journal-leetcode-daily skill and make exactly one morning pass: pick today\'s LeetCode problem and write its introduction. ' +
  'Never mark the daily task done, never solve the problem, never use his LeetCode login. ' +
  'If the Journal is unreachable or a command fails twice, stop and report one line; never build, deploy or restart anything.';

export async function ensureLeetCodeCron() {
  if (process.env.LEETCODE_CRON_DISABLED === '1' || !isOpenClawCliAvailable()) return;
  const job = await findOpenClawCronJob({
    jobId: process.env.OPENCLAW_LEETCODE_CRON_ID,
    jobName: LEETCODE_CRON_NAME,
  });
  if (job) return;
  await runOpenClawCli([
    'cron',
    'add',
    '--name',
    LEETCODE_CRON_NAME,
    '--description',
    'Picks the LeetCode problem where a day of practice pays most and writes a short introduction for it',
    '--declaration-key',
    DECLARATION_KEY,
    '--cron',
    '30 5 * * *',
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
