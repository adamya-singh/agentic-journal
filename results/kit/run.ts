// npm run results:test [-- <result>] [-- --save]
// Runs every App check in results/app (or the one for <result>), each way in a fresh test Journal, and prints one line
// per result: "works", "broken: <why> (way: ...)" or "not checked: setup failed at ...". With --save each checked
// result is recorded in the data folder's results/runs.json, and every result run (checked or not) is added to its
// history (results/history.jsonl); without it nothing outside the fake home and the runs
// folder is written. A way that does not work keeps its scratch folder (access log, sent.jsonl, fence log, server
// output, and a picture of each page the screen had open) under /home/openclaw/aj-results-runs; a clean pass keeps
// nothing. A way gets 2 minutes (or the minutes its check asks for). A result whose test is off (disabled in results/list.md) is not run: it prints
// "<result>: disabled (why)" and nothing of it is saved.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { backendDataDir } from '@/lib/backend-data';
import { SetupFailed, type AppCheck } from './checks';
import { doors } from './doors';
import { buildFence, newScratch, refused, startJournal } from './launcher';
import { disabledLine, disabledResults, readList } from './list';
import { saveAppOutcome } from './runs';

type Outcome = { way: string; kind: 'works' | 'broken' | 'not checked'; why: string; note: string };

const CHECKOUT = path.resolve(import.meta.dirname, '../..');
const APP = path.join(CHECKOUT, 'results', 'app');
const WAY_LIMIT_MS = 2 * 60_000;

async function loadChecks(only: string | undefined): Promise<AppCheck[]> {
  const listed = new Set(readList().flatMap((area) => area.results.map((result) => result.id)));
  const checks: AppCheck[] = [];
  for (const file of fs.readdirSync(APP).filter((name) => name.endsWith('.ts')).sort()) {
    const check = (await import(path.join(APP, file))).default as AppCheck;
    if (!listed.has(check.result)) throw new Error(`results/app/${file} names ${check.result}, which is not in results/list.md`);
    if (checks.some((other) => other.result === check.result)) throw new Error(`two App checks name ${check.result}`);
    checks.push(check);
  }
  const chosen = checks.filter((check) => !only || check.result === only);
  if (!chosen.length) throw new Error(`no App check for ${only}`);
  return chosen;
}

async function runWay(check: AppCheck, way: string): Promise<Outcome> {
  const act = check.ways[way];
  const scratch = newScratch(`${check.result}-${way}`);
  const started = Date.now();
  const journal = await startJournal(scratch, { on: check.on, clock: check.clock, secrets: check.secrets });
  const d = doors(journal);
  let outcome: Omit<Outcome, 'note'>;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    const minutes = check.minutes ?? WAY_LIMIT_MS / 60_000;
    timer = setTimeout(() => reject(new Error(`did not finish in ${minutes} minutes`)), minutes * 60_000);
  });
  try {
    await Promise.race([act(d), late]);
    outcome = { way, kind: 'works', why: '' };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    outcome = { way, kind: error instanceof SetupFailed ? 'not checked' : 'broken', why };
  } finally {
    clearTimeout(timer);
  }
  const screenPeak = await d.closeScreen(outcome.kind !== 'works');
  const peak = journal.stop();
  const refusals = refused(scratch);
  const keep = outcome.kind !== 'works' || refusals.length > 0;
  if (!keep) fs.rmSync(scratch, { recursive: true });
  const note = `${((Date.now() - started) / 1000).toFixed(1)} s, peak ${peak} MB` + (screenPeak ? `, browser peak ${screenPeak} MB` : '') +
    (refusals.length ? `, the fence refused ${refusals.length} things` : '') + (keep ? `; kept ${scratch}` : '');
  return { ...outcome, note };
}

/** The result's one line: broken if any way is, else not checked if any way could not be set up, else works. */
function verdict(outcomes: Outcome[]): { kind: Outcome['kind']; detail: string } {
  for (const kind of ['broken', 'not checked'] as const) {
    const failed = outcomes.filter((outcome) => outcome.kind === kind);
    const whys = [...new Set(failed.map((outcome) => outcome.why))];
    const ways = (why: string) => failed.filter((outcome) => outcome.why === why).map((outcome) => outcome.way);
    if (whys.length) return { kind, detail: whys.map((why) => `${why} (way: ${ways(why).join(' / ')})`).join('; ') };
  }
  return { kind: 'works', detail: '' };
}

const args = process.argv.slice(2);
const save = args.includes('--save');
try {
  const checks = await loadChecks(args.find((arg) => !arg.startsWith('--')));
  const off = disabledResults();
  for (const check of checks.filter((one) => off.has(one.result))) console.log(disabledLine(check.result, off.get(check.result)!.why));
  const on = checks.filter((check) => !off.has(check.result));
  if (on.length) buildFence();
  const commit = execFileSync('git', ['-C', CHECKOUT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf-8' }).trim();
  for (const check of on) {
    const outcomes: Outcome[] = [];
    for (const way of Object.keys(check.ways)) outcomes.push(await runWay(check, way));
    const { kind, detail } = verdict(outcomes);
    console.log(`${check.result}: ${kind}${detail ? `: ${detail}` : ''}`);
    for (const outcome of outcomes) console.log(`    ${outcome.way}: ${outcome.kind} (${outcome.note})`);
    if (save) saveAppOutcome(backendDataDir(), check.result, { kind, detail, at: new Date().toISOString(), commit });
  }
} catch (error) {
  console.error(`results:test: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
