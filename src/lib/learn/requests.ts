// Asking OpenClaw to build a card. A build is one long run of the agentic-journal-learning-card skill, launched as
// a one-shot cron job in its own session (the OA preview's pattern): it reads his material and writes the card
// through the CLI. The skill is resumable, so a run cut off by its timeout is continued (`continueCard`), not lost.
//
// His words never go into the launch message: the message only names the card, and the skill reads the request
// from `learn begin`. The CLI is run with execFile (no shell), so nothing he typed is ever interpreted.
import { isOpenClawCliAvailable, runOpenClawCli } from '../openclaw-cron.ts';
import { PracticeError } from '../practice/error.ts';
import { cardOrRefuse, changeCard, createCard, isStale, lastHeard } from './store.ts';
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

/** A build is a chain of runs, one step each: it may hand itself on this many times between his requests. */
export const HANDOFFS_MAX = 80;
/** A handed-on run starts this long after the one that handed it on. */
export const HANDOFF_DELAY_MS = 10_000;

/** Runs the OpenClaw CLI (or the tests' stand-in); its stdout. */
export async function runCli(args: string[]): Promise<string> {
  const out = await (standIn ?? runOpenClawCli)(args);
  return typeof out === 'string' ? out : JSON.stringify(out ?? '');
}
const HANDOFF_NOTE_MAX = 600;

/** The message the build run gets. The repository is named so `npm run` finds the Journal's CLI. */
export function buildMessage(id: string, repo = process.cwd()): string {
  return `Use the ${LEARN_SKILL} skill and build learning card ${id}: run \`npm run -s learn -- begin --id ${id}\` in ${repo} first; ` +
    'it holds his request and where things go. Read his request from there, not from this message. ' +
    'Never build, deploy or restart the Journal.';
}

/** The arguments of the one-shot launch, for `openclaw` (exported so the exact call can be read and tested). */
export function launchArgs(id: string, now = new Date(), delayMs = 10_000): string[] {
  return [
    'cron', 'add',
    '--name', `Agentic Journal Learning Card ${id}`,
    '--description', `Builds the learning card ${id} from his material`,
    '--at', new Date(now.getTime() + delayMs).toISOString(),
    '--session', 'isolated',
    '--message', buildMessage(id),
    '--delete-after-run',
    '--no-deliver',
    '--timeout-seconds', String(BUILD_TIMEOUT_SECONDS),
    '--json',
  ];
}

/**
 * Launches a build of the card. False when builds are not available (the card stays as it is). A launch that
 * fails marks the card failed with why, so the page offers to try again.
 */
export async function launch(id: string, now = new Date(), delayMs?: number): Promise<boolean> {
  if (!buildsAvailable()) return false;
  try {
    await (standIn ?? runOpenClawCli)(launchArgs(id, now, delayMs));
    return true;
  } catch (e) {
    const why = e instanceof Error ? e.message.split('\n')[0]!.slice(0, 200) : 'unknown error';
    changeCard(id, (card) => { card.status = 'failed'; card.error = `OpenClaw could not be asked to build it (${why}).`; });
    return false;
  }
}

/** He asks for a card: it is made (status requested) and its build launched when that is possible. */
export async function requestCard(prompt: string, now = new Date()): Promise<{ card: LearnCard; launched: boolean }> {
  const card = createCard(prompt, now);
  const launched = await launch(card.id, now);
  return { card: cardOrRefuse(card.id), launched };
}

/** Starts a failed build again, or one nobody has heard from in a while (stale). Refused for anything else. */
export async function continueCard(id: string, now = new Date()): Promise<{ card: LearnCard; launched: boolean }> {
  const card = cardOrRefuse(id);
  if (card.status === 'ready') throw new PracticeError(`"${card.name}" is ready; there is no build to continue.`, 409);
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
    c.progress = [...c.progress, { at: now.toISOString(), note: 'Asked OpenClaw to continue the build.' }].slice(-40);
  }, now);
  const launched = await launch(id, now);
  return { card: cardOrRefuse(id), launched };
}

/**
 * A build run that cannot finish in its time hands the rest on: its note (where the build stands, what is left) goes
 * into the card's progress, where the next run's `begin` reads it, and a fresh run is launched a minute later. At
 * most HANDOFFS_MAX times between his requests, so a build that never converges stops and he sees it.
 */
export async function handoffCard(id: string, note: string, now = new Date()) {
  const card = cardOrRefuse(id);
  const clean = String(note ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new PracticeError('Say where the build stands and what is left: --note "<where it stands and what is left>".');
  if (card.status === 'ready') throw new PracticeError(`"${id}" is ready; there is no build to hand on. Grow it in this run, or stop.`, 409);
  if (card.status === 'failed') throw new PracticeError(`"${id}" has failed (${card.error ?? 'no reason given'}); a failed build is not handed on. He continues it from the page.`, 409);
  if (!buildsAvailable()) throw new PracticeError('A fresh run cannot be launched from here (the OpenClaw CLI is missing or builds are turned off). Note where you stopped with `learn note` and end the run; he can continue it from the page.', 409);
  const used = card.handoffs ?? 0;
  if (used >= HANDOFFS_MAX) {
    throw new PracticeError(`This build has already been handed on ${used} times, the most it may be. Finish what you can in this run, note where it stands, and stop: he continues it from the page.`, 409);
  }
  const at = new Date(now.getTime() + HANDOFF_DELAY_MS);
  changeCard(id, (c) => {
    c.handoffs = used + 1;
    delete c.tend;                  // a run that hands on ended well: the watchdog's count starts again
    c.progress = [...c.progress, { at: now.toISOString(), note: `Handed on (${used + 1} of ${HANDOFFS_MAX}): ${clean.slice(0, HANDOFF_NOTE_MAX)}` }].slice(-40);
  }, now);
  const launched = await launch(id, now, HANDOFF_DELAY_MS);
  return { id, launched, at: at.toISOString(), handoffs: used + 1, handoffsLeft: HANDOFFS_MAX - used - 1 };
}
