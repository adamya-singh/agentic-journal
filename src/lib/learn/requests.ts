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
/** A build of an exam's card may take 45 minutes; an hour leaves it room, and a run cut off is continued. */
export const BUILD_TIMEOUT_SECONDS = 3600;

/** Whether a build can be launched from here: the OpenClaw CLI is installed and builds are not turned off. */
export const buildsAvailable = () => process.env.LEARN_BUILD_DISABLED !== '1' && isOpenClawCliAvailable();

/** The message the build run gets. The repository is named so `npm run` finds the Journal's CLI. */
export function buildMessage(id: string, repo = process.cwd()): string {
  return `Use the ${LEARN_SKILL} skill and build learning card ${id}: run \`npm run -s learn -- begin --id ${id}\` in ${repo} first; ` +
    'it holds his request and where things go. Read his request from there, not from this message. ' +
    'Never build, deploy or restart the Journal.';
}

/** The arguments of the one-shot launch, for `openclaw` (exported so the exact call can be read and tested). */
export function launchArgs(id: string, now = new Date()): string[] {
  return [
    'cron', 'add',
    '--name', `Agentic Journal Learning Card ${id}`,
    '--description', `Builds the learning card ${id} from his material`,
    '--at', new Date(now.getTime() + 10_000).toISOString(),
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
async function launch(id: string, now = new Date()): Promise<boolean> {
  if (!buildsAvailable()) return false;
  try {
    await runOpenClawCli(launchArgs(id, now));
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
    c.progress = [...c.progress, { at: now.toISOString(), note: 'Asked OpenClaw to continue the build.' }].slice(-40);
  }, now);
  const launched = await launch(id, now);
  return { card: cardOrRefuse(id), launched };
}
