// npm run results [-- --json] [-- --data <dir>]
// Reads every live result now, joins the last test runs (results/runs.json), and prints the report. Writes nothing
// and sends nothing.
import * as fs from 'fs';
import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { parseJsonObjectOutput, runOpenClawCli } from '@/lib/openclaw-cron';
import { lastOkFromRuns, recurringJobs, toCronJob, type CronJob, type RawCronJob } from '@/lib/uptime/cron-jobs';
import type { DayMap } from '@/lib/uptime/history';
import { readList } from './list';
import { liveContext, runLiveChecks } from './live';
import { brokenInTest, buildReport, failedRecord, mornings, worksInTest } from './report';
import { readRuns } from './runs';
import { readState, withReadings } from './state';
import type { LiveState, ResultLine, ResultsReport } from './types';

/** What the uptime monitor has read of each job's run log (uptime/history.json, src/lib/uptime/monitor.ts). */
interface UptimeRuns { cronLastOk?: Record<string, number>; cronLastSummary?: Record<string, string>; runs?: Record<string, DayMap> }

function uptimeRuns(dataDir: string): UptimeRuns {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'uptime', 'history.json'), 'utf-8')) as UptimeRuns;
  } catch {
    return {};
  }
}

/** OpenClaw's recurring jobs now; null when the gateway could not list them. */
async function readCrons(dataDir: string): Promise<CronJob[] | null> {
  let parsed: Record<string, unknown> | null;
  try {
    parsed = parseJsonObjectOutput(await runOpenClawCli(['cron', 'list', '--all', '--json'], 30_000));
  } catch {
    return null;
  }
  if (!parsed || !Array.isArray(parsed.jobs)) return null;
  const uptime = uptimeRuns(dataDir);
  return recurringJobs(parsed.jobs as RawCronJob[]).map((job) => {
    const lastOk = lastOkFromRuns(uptime.cronLastOk?.[job.id!], uptime.runs?.[`cron:${job.id}`], Date.now());
    return toCronJob(job, lastOk, uptime.cronLastSummary?.[job.id!]);
  });
}

const HEADINGS: [LiveState, string][] = [
  ['not-arriving', 'Not arriving'],
  ['waiting-on-you', 'Waiting on you'],
  ['switched-off', 'Switched off'],
  ['unknown', 'Unknown'],
];

/** The test lines of one result: "Broken in test · detail", "Failed the last 2 mornings; …", "6 of the last 7 mornings". */
function testLines(result: ResultLine): string[] {
  const lines: string[] = [];
  if (result.app) lines.push(result.app.passed ? 'Works in test' : `Broken in test · ${result.app.detail}`);
  if (result.agent) {
    lines.push(result.agent.broken ? `${failedRecord(result.agent)} ${result.agent.last.detail}` : mornings(result.agent));
  }
  return lines;
}

function text(report: ResultsReport): string {
  const { counts } = report;
  const lines = [
    `${counts.total} results: ${counts.brokenInTest} broken in test, ${counts.worksInTest} work in test, ` +
      `${counts.arriving} arriving, ${counts.notArriving} not arriving, ${counts.waitingOnYou} waiting on you, ` +
      `${counts.switchedOff} switched off, ${counts.unknown} unknown, ${counts.notChecked} not checked yet`,
  ];
  const all = report.areas.flatMap((area) => area.results);
  for (const [heading, here] of [
    ['Broken in test', all.filter(brokenInTest)],
    ['Works in test', all.filter(worksInTest)],
  ] as const) {
    if (here.length === 0) continue;
    lines.push('', heading);
    for (const result of here) lines.push(`  ${result.sentence}`, ...testLines(result).map((line) => `      ${line}`));
  }
  for (const [state, heading] of HEADINGS) {
    const here = all.filter((result) => result.live?.state === state);
    if (here.length === 0) continue;
    lines.push('', heading);
    for (const result of here) lines.push(`  ${result.sentence}`, `      ${result.live!.detail}`);
  }
  lines.push('', `${counts.arriving} arriving.`, `${counts.worksInTest} work in test.`, `${counts.notChecked} not checked yet.`);
  return lines.join('\n');
}

const args = process.argv.slice(2);
const dataAt = args.indexOf('--data');
const dataDir = dataAt >= 0 ? path.resolve(args[dataAt + 1]) : backendDataDir();
const now = new Date();
const readings = runLiveChecks(liveContext(dataDir, await readCrons(dataDir), now));
const report = buildReport(readList(), withReadings(readState(dataDir), readings, now, false), now, readRuns(dataDir));
console.log(args.includes('--json') ? JSON.stringify(report, null, 2) : text(report));
