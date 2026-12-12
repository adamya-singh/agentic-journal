// npm run results [-- --json] [-- --data <dir>]
// Reads every live result now, joins the last test runs (results/runs.json), and prints the report. Results whose test
// is off (disabled in results/list.md) are counted and listed on their own, with the day and the reason.
// npm run results -- --disabled [-- --json]
// Prints only the results whose test is off: each with its day and reason.
// npm run results -- --history <area.name> [-- --limit <n>] [-- --json] [-- --data <dir>]
// Prints that result's history (results/history.jsonl), newest first: every saved test run and every change in its
// live state. Either way it writes nothing and sends nothing.
import * as fs from 'fs';
import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { parseJsonObjectOutput, runOpenClawCli } from '@/lib/openclaw-cron';
import { lastOkFromRuns, recurringJobs, toCronJob, type CronJob, type RawCronJob } from '@/lib/uptime/cron-jobs';
import type { DayMap } from '@/lib/uptime/history';
import { readList, type ListedResult } from './list';
import { liveContext, runLiveChecks } from './live';
import { readHistory, type HistoryEntry } from './history';
import { brokenInTest, buildReport, failedOnceInTest, failedOnceRecord, failedRecord, mornings, worksInTest } from './report';
import { readRuns } from './runs';
import { readState, withReadings } from './state';
import type { LiveState, ResultLine, ResultsReport } from './types';
import { num, plural } from './words';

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

/** "Dec 10 2026, 7:17 AM". */
const whenWords = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * The test lines of one result: "Broken in test · detail", "Failed the last 2 mornings; …",
 * "Failed once · Dec 10 2026, 7:17 AM · detail", "6 of the last 7 mornings".
 */
function testLines(result: ResultLine): string[] {
  const lines: string[] = [];
  if (result.app) lines.push(result.app.passed ? 'Works in test' : `Broken in test · ${result.app.detail}`);
  const { agent } = result;
  if (agent?.broken) lines.push(`${failedRecord(agent)} ${agent.last.detail}`);
  else if (agent?.failedOnce) lines.push(`Failed once · ${whenWords(agent.last.at)} · ${agent.last.detail}`, failedOnceRecord(agent));
  else if (agent) lines.push(mornings(agent));
  return lines;
}

function text(report: ResultsReport): string {
  const { counts } = report;
  const lines = [
    `${counts.total} results: ${counts.brokenInTest} broken in test, ${counts.failedOnce} failed once, ` +
      `${counts.worksInTest} work in test, ` +
      `${counts.arriving} arriving, ${counts.notArriving} not arriving, ${counts.waitingOnYou} waiting on you, ` +
      `${counts.switchedOff} switched off, ${counts.unknown} unknown, ${counts.notChecked} not checked yet, ` +
      `${counts.disabled} test off`,
  ];
  const all = report.areas.flatMap((area) => area.results);
  for (const [heading, here] of [
    ['Broken in test', all.filter(brokenInTest)],
    ['Failed once', all.filter(failedOnceInTest)],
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
  const off = all.filter((result) => result.disabled);
  if (off.length) lines.push('', 'Test off', ...disabledLines(off));
  lines.push('', `${counts.arriving} arriving.`, `${counts.worksInTest} work in test.`, `${counts.notChecked} not checked yet.`,
    `${counts.disabled} test off.`);
  return lines.join('\n');
}

/** Each result whose test is off: its sentence, then its name, the day and why, indented. */
function disabledLines(results: (ResultLine | ListedResult)[]): string[] {
  return results.flatMap((result) => [
    `  ${result.sentence}`,
    `      ${result.id} · test off since ${result.disabled!.since} · ${result.disabled!.why}`,
  ]);
}

const OUTCOME_WORDS: Record<HistoryEntry['outcome'], string> = {
  passed: 'passed',
  broken: 'broken',
  'not-checked': 'not checked',
  arriving: 'arriving',
  'not-arriving': 'not arriving',
  'waiting-on-you': 'waiting on you',
  'switched-off': 'switched off',
  unknown: 'could not check',
};
const KIND_WORDS: Record<HistoryEntry['kind'], string> = { app: 'App check', agent: 'Agent run', live: 'Live' };

/** "Dec 10 2026, 7:17 AM  App check  passed  3ae1891", then the reason, indented, when it did not pass. */
function historyLines(entries: HistoryEntry[]): string[] {
  return entries.flatMap((entry) => {
    const when = whenWords(entry.at);
    const facts = [
      entry.model, entry.commit, entry.seconds !== undefined ? `${num(entry.seconds)} s` : '',
      entry.tokens !== undefined ? `${num(entry.tokens)} tokens` : '', entry.scenario ? `scenario ${entry.scenario}` : '',
      entry.backfilled ? 'saved before the history began' : '',
    ].filter(Boolean);
    const line = `${when.padEnd(24)} ${KIND_WORDS[entry.kind].padEnd(10)} ${OUTCOME_WORDS[entry.outcome] ?? entry.outcome}` +
      (facts.length ? `  (${facts.join(', ')})` : '');
    const said = entry.detail && entry.outcome !== 'passed' ? [`    ${entry.detail}`] : [];
    return [line, ...said];
  });
}

const args = process.argv.slice(2);
const flag = (name: string) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : undefined);
const dataDir = flag('--data') ? path.resolve(flag('--data')!) : backendDataDir();
const historyOf = flag('--history');
if (args.includes('--disabled')) {
  const off = readList().flatMap((area) => area.results).filter((result) => result.disabled);
  if (args.includes('--json')) console.log(JSON.stringify(off.map(({ id, sentence, disabled }) => ({ id, sentence, ...disabled })), null, 2));
  else if (!off.length) console.log('No result has its test off.');
  else console.log([`${plural(off.length, 'result')} with the test off (results/list.md):`, ...disabledLines(off)].join('\n'));
} else if (historyOf !== undefined) {
  const listed = readList().flatMap((area) => area.results).find((result) => result.id === historyOf);
  if (!listed) {
    console.error(`results: there is no result "${historyOf}" in results/list.md`);
    process.exit(1);
  }
  const all = readHistory(dataDir).get(historyOf) ?? [];
  const entries = flag('--limit') ? all.slice(0, Math.max(1, Number(flag('--limit')) || 1)) : all;
  if (args.includes('--json')) console.log(JSON.stringify({ result: historyOf, sentence: listed.sentence, entries }, null, 2));
  else {
    console.log(`${listed.sentence} (${historyOf})`);
    console.log(entries.length ? historyLines(entries).join('\n') : 'No run of it is in the history yet.');
    if (entries.length < all.length) console.log(`… ${num(all.length - entries.length)} older not shown.`);
  }
} else {
  const now = new Date();
  const readings = runLiveChecks(liveContext(dataDir, await readCrons(dataDir), now));
  const report = buildReport(readList(), withReadings(readState(dataDir), readings, now, false), now, readRuns(dataDir));
  console.log(args.includes('--json') ? JSON.stringify(report, null, 2) : text(report));
}
