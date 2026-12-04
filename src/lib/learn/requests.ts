// Asking OpenClaw to build a card. A build is many short runs of the agentic-journal-learning-card skill, each
// launched as a one-shot cron job in its own session (the OA preview's pattern) and named by a run id in its message.
// A run does one step and hands off; in a parallel step up to PARALLEL runs work at once, each on its own unit
// (claims.ts). A build cut off (a run's timeout, the gateway restarting) is continued (`continueCard`), not lost.
//
// His words never go into the launch message: the message only names the card, and the skill reads the request
// from `learn begin`. The CLI is run with execFile (no shell), so nothing he typed is ever interpreted.
import { isOpenClawCliAvailable, runOpenClawCli } from '../openclaw-cron.ts';
import { PracticeError } from '../practice/error.ts';
import { newRunId, PARALLEL, readClaims, releaseRun, schedule, settle, wanted, writeClaims } from './claims.ts';
import { warmPdfFacts } from './steps.ts';
import { blockingAsks, cardOrRefuse, changeCard, createCard, isStale, lastHeard, withCardLock } from './store.ts';
import type { LearnCard } from './types.ts';

export const LEARN_SKILL = 'agentic-journal-learning-card';
/** One run of a build does one step (steps.ts) in about 25 minutes; this is its hard limit. */
export const BUILD_TIMEOUT_SECONDS = 1800;

/** What runs a launch: the OpenClaw CLI, or (tests only) a stand-in that records the call, so no real cron is made. */
type Runner = (args: string[]) => Promise<unknown>;
let standIn: Runner | null = null;
export function setLaunchRunner(runner: Runner | null) { standIn = runner; }

/** Whether a build can be launched from here: the OpenClaw CLI is installed and builds are not turned off. */
export const buildsAvailable = () => process.env.LEARN_BUILD_DISABLED !== '1' && (standIn !== null || isOpenClawCliAvailable());

/** A build is a chain of runs, one step each: handoffs may launch this many runs between his requests. */
export const HANDOFFS_MAX = 200;
/** A handed-on run starts this long after the one that handed it on. */
export const HANDOFF_DELAY_MS = 10_000;

/** Runs the OpenClaw CLI (or the tests' stand-in); its stdout. */
export async function runCli(args: string[]): Promise<string> {
  const out = await (standIn ?? runOpenClawCli)(args);
  return typeof out === 'string' ? out : JSON.stringify(out ?? '');
}
const HANDOFF_NOTE_MAX = 600;

/** The message the build run gets. The repository is named so `npm run` finds the Journal's CLI; the run id, so `begin` knows the run. */
export function buildMessage(id: string, repo = process.cwd(), runId?: string): string {
  return `Use the ${LEARN_SKILL} skill and build learning card ${id}: run \`npm run -s learn -- begin --id ${id}${runId ? ` --run ${runId}` : ''}\` in ${repo} first; ` +
    'it holds his request and where things go. Read his request from there, not from this message. ' +
    'Never build, deploy or restart the Journal.';
}

/** The arguments of the one-shot launch, for `openclaw` (exported so the exact call can be read and tested). */
export function launchArgs(id: string, now = new Date(), delayMs = 10_000, runId?: string): string[] {
  return [
    'cron', 'add',
    '--name', `Agentic Journal Learning Card ${id}`,
    '--description', `Builds the learning card ${id} from his material`,
    '--at', new Date(now.getTime() + delayMs).toISOString(),
    '--session', 'isolated',
    '--message', buildMessage(id, process.cwd(), runId),
    '--delete-after-run',
    '--no-deliver',
    '--timeout-seconds', String(BUILD_TIMEOUT_SECONDS),
    '--json',
  ];
}

/**
 * Launches the runs reserved for the card (scheduled in claims.json under its lock), one after the other. A run that
 * cannot be launched is taken back (and, when a handoff `counted` it, uncounted); when none could, the card is marked
 * failed with why, so the page offers to try again. The runs launched.
 */
async function launchRuns(id: string, runIds: string[], now: Date, delayMs: number, counted: boolean): Promise<string[]> {
  const launched: string[] = [];
  const failed: string[] = [];
  let why = '';
  const started = Date.now();
  for (const runId of runIds) {
    // Launched one by one, so a later one starts as late as the earlier launches took (whole seconds).
    const late = Math.floor((Date.now() - started) / 1000) * 1000;
    try {
      await (standIn ?? runOpenClawCli)(launchArgs(id, new Date(now.getTime() + late), delayMs, runId));
      launched.push(runId);
    } catch (e) {
      failed.push(runId);
      why = e instanceof Error ? e.message.split('\n')[0]!.slice(0, 200) : 'unknown error';
    }
  }
  if (failed.length > 0) {
    withCardLock(id, () => {
      const claims = readClaims(id);
      claims.scheduled = claims.scheduled.filter((s) => !failed.includes(s.runId));
      writeClaims(id, claims);
      changeCard(id, (card) => {
        if (counted) card.handoffs = Math.max(0, (card.handoffs ?? 0) - failed.length);
        if (launched.length === 0) { card.status = 'failed'; card.error = `OpenClaw could not be asked to build it (${why}).`; }
      });
    });
  }
  return launched;
}

/**
 * Launches as many runs as the card's step can use now (claims.ts `wanted`: up to PARALLEL in a parallel step, one in
 * a serial step when nothing else is at work). The runs launched; none when builds are not available.
 */
export async function fillCard(id: string, now = new Date(), delayMs = HANDOFF_DELAY_MS): Promise<string[]> {
  if (!buildsAvailable()) return [];
  warmPdfFacts(id);
  const runIds = withCardLock(id, () => {
    const card = cardOrRefuse(id);
    const claims = settle(card, readClaims(id), now);
    const runs = Array.from({ length: wanted(card, claims) }, newRunId);
    schedule(claims, runs, now, delayMs);
    writeClaims(id, claims);
    return runs;
  });
  return launchRuns(id, runIds, now, delayMs, false);
}

/** He asks for a card: it is made (status requested, its intake due) and its build launched when that is possible. */
export async function requestCard(prompt: string, now = new Date()): Promise<{ card: LearnCard; launched: boolean }> {
  const card = createCard(prompt, now, { intake: true });
  const launched = (await fillCard(card.id, now)).length > 0;
  return { card: cardOrRefuse(card.id), launched };
}

/** Starts a failed build again, or one nobody has heard from in a while (stale, as a reopened card is). Refused for anything else. */
export async function continueCard(id: string, now = new Date()): Promise<{ card: LearnCard; launched: boolean }> {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') throw new PracticeError(`"${card.name}" is ready; there is no build to continue.`, 409);
  if (card.status !== 'failed' && blockingAsks(card).length > 0) throw new PracticeError(`"${card.name}" waits for your answer to a question on the card; answering it continues the build.`, 409);
  if (card.status !== 'failed' && !isStale(card, now)) {
    const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(lastHeard(card))) / 60_000));
    throw new PracticeError(`"${card.name}" is still being built (last heard from ${minutes} min ago); it can be continued once nothing has been heard for 40 minutes.`, 409);
  }
  if (!buildsAvailable()) throw new PracticeError('OpenClaw cannot be asked from here (its CLI is missing or builds are turned off), so the build cannot be continued now.', 409);
  changeCard(id, (c) => {
    if (c.status === 'failed') c.status = 'requested';
    c.error = null;
    c.handoffs = 0;                 // he asked again: the build gets its handoffs afresh
    delete c.tend;
    delete c.reopened;
    c.progress = [...c.progress, { at: now.toISOString(), note: 'Asked OpenClaw to continue the build.' }].slice(-40);
  }, now);
  // Nothing was heard for 40 minutes (or it failed): nothing holds a claim any more.
  withCardLock(id, () => writeClaims(id, { version: 1, claims: [], scheduled: [] }));
  const launched = (await fillCard(id, now)).length > 0;
  return { card: cardOrRefuse(id), launched };
}

/**
 * A run hands the rest on: its note (what it did, what is left) goes into the card's progress, where later runs'
 * `begin` reads it; what it held (`runId`) is let go; and the runs the step can use now are launched 10 seconds later
 * (fillCard's rule; the run that finishes the last unit of a parallel step launches the serial step after it). At most
 * HANDOFFS_MAX runs between his requests, so a build that never converges stops and he sees it.
 */
export async function handoffCard(id: string, note: string, now = new Date(), runId?: string) {
  const clean = String(note ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new PracticeError('Say where the build stands and what is left: --note "<where it stands and what is left>".');
  const refusedFor = (card: LearnCard) => {
    if (card.status === 'ready') return new PracticeError(`"${id}" is ready; there is no build to hand on. Grow it in this run, or stop.`, 409);
    if (card.status === 'failed') return new PracticeError(`"${id}" has failed (${card.error ?? 'no reason given'}); a failed build is not handed on. He continues it from the page.`, 409);
    return null;
  };
  const first = refusedFor(cardOrRefuse(id));
  if (first) throw first;
  if (!buildsAvailable()) throw new PracticeError('A fresh run cannot be launched from here (the OpenClaw CLI is missing or builds are turned off). Note where you stopped with `learn note` and end the run; he can continue it from the page.', 409);
  warmPdfFacts(id);
  const plan = withCardLock(id, () => {
    const card = cardOrRefuse(id);
    const refused = refusedFor(card);
    if (refused) throw refused;
    let claims = settle(card, readClaims(id), now);
    if (runId) claims = releaseRun(claims, runId);
    const used = card.handoffs ?? 0;
    const want = wanted(card, claims);
    const n = Math.min(want, Math.max(0, HANDOFFS_MAX - used));
    if (want > 0 && n === 0) {
      writeClaims(id, claims);
      throw new PracticeError(`This build has already launched ${used} runs, the most it may. Finish what you can in this run, note where it stands, and stop: he continues it from the page.`, 409);
    }
    const runs = Array.from({ length: n }, newRunId);
    schedule(claims, runs, now, HANDOFF_DELAY_MS);
    writeClaims(id, claims);
    changeCard(id, (c) => {
      c.handoffs = used + n;
      delete c.tend;                  // a run that hands on ended well: the watchdog's count starts again
      c.progress = [...c.progress, { at: now.toISOString(), note: `Handed on (${used + n} of ${HANDOFFS_MAX}${n === 1 ? '' : `, ${n} runs launched`}): ${clean.slice(0, HANDOFF_NOTE_MAX)}` }].slice(-40);
    }, now);
    return { runs, used: used + n, parallel: { active: claims.claims.length, scheduled: claims.scheduled.length, max: PARALLEL } };
  });
  const launched = await launchRuns(id, plan.runs, now, HANDOFF_DELAY_MS, true);
  const handoffs = plan.used - (plan.runs.length - launched.length);
  return {
    id, launched: launched.length, runs: launched, at: new Date(now.getTime() + HANDOFF_DELAY_MS).toISOString(),
    handoffs, handoffsLeft: Math.max(0, HANDOFFS_MAX - handoffs),
    parallel: { ...plan.parallel, scheduled: plan.parallel.scheduled - (plan.runs.length - launched.length) },
  };
}
