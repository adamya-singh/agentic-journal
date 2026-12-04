// The watchdog of learning-card builds. A build is a chain of short runs, each ending with `learn handoff`; a run that
// dies (its timeout, a crash, the gateway restarting) launches nothing, and the chain stops with nobody told. The
// watchdog is a command job (`--every 5m`, no model, so it costs nothing while idle) that runs `learn tend`: a card
// being built that nothing has been heard from for 20 minutes gets a fresh run. Three relaunches in a row with no
// progress between them and the card fails with the step it is stuck at, so a step that always kills its run stops.
//
// The job is added when a run begins (`learn begin`) and removed by the first `tend`, `ready` or `fail` that finds no
// card being built. `tend` is safe to run at any time: it only launches for a quiet card with no run of its own
// scheduled or running, and does nothing when builds are turned off.
//
// Several runs may work on one card at once (claims.ts): quiet means nothing heard from any of them, and a relaunch
// fills the step as a handoff does (up to PARALLEL runs). `tend` also lets go of claims whose lease has run out, and
// of every claim of a quiet card none of whose runs is scheduled or running: those runs are dead. A card waiting for
// his answer to a blocking question (`wait-answer`) is left alone.
import { parseJsonObjectOutput } from '../openclaw-cron.ts';
import { BEGIN_NOTES } from './build.ts';
import { ledgerWrittenAt, readLedgerFile } from './reading.ts';
import { settleSaved, writeClaims } from './claims.ts';
import { buildsAvailable, fillCard, runCli } from './requests.ts';
import { solveState } from './solve.ts';
import { stepKind, stepOf } from './steps.ts';
import { cardOrRefuse, changeCard, lastHeard, listCards, withCardLock } from './store.ts';
import type { LearnCard } from './types.ts';

export const WATCHDOG_NAME = 'Agentic Journal Learning Card Watchdog';
export const WATCHDOG_KEY = 'agentic-journal.learn-tend.v1';
export const WATCHDOG_EVERY = '5m';
/** Nothing heard from a build for this long and it gets a fresh run. */
export const QUIET_MS = 20 * 60_000;
/** Fresh runs in a row with no progress between them before the card fails. */
export const TEND_MAX = 3;
/** The note `tend` leaves when it relaunches; not progress, so it does not reset the count. */
export const TEND_NOTE = 'The watchdog started a fresh run';

/** The job's arguments: `node scripts/learn.ts tend` in this repository, run directly (no shell, no model). */
export function watchdogArgs(repo = process.cwd()): string[] {
  return [
    'cron', 'add',
    '--name', WATCHDOG_NAME,
    '--description', 'Starts a fresh run of a learning-card build nothing has been heard from for 20 minutes (learn tend); removes itself when no card is being built',
    '--declaration-key', WATCHDOG_KEY,
    '--every', WATCHDOG_EVERY,
    '--command-argv', JSON.stringify([process.execPath, '--env-file-if-exists=.env', `${repo}/scripts/learn.ts`, 'tend']),
    '--command-cwd', repo,
    '--no-deliver',
    '--timeout-seconds', '300',
    '--json',
  ];
}

interface Job { id: string; name: string; enabled: boolean; running: boolean }
async function jobs(): Promise<Job[]> {
  const parsed = parseJsonObjectOutput(await runCli(['cron', 'list', '--all', '--json']));
  const list = Array.isArray(parsed?.jobs) ? (parsed.jobs as Record<string, unknown>[]) : [];
  return list.flatMap((j) => (j && typeof j.id === 'string' && typeof j.name === 'string'
    ? [{ id: j.id, name: j.name, enabled: j.enabled === true, running: typeof (j.state as { runningAtMs?: unknown } | undefined)?.runningAtMs === 'number' }]
    : []));
}

const building = (c: LearnCard) => !c.archived && (c.status === 'building' || c.status === 'requested');
const errorOf = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0]!.slice(0, 200) : String(e));

/** Adds the watchdog unless it is there. Never throws: a build goes on without it. */
export async function ensureWatchdog(): Promise<'added' | 'exists' | 'disabled' | `error: ${string}`> {
  if (!buildsAvailable()) return 'disabled';
  try {
    if ((await jobs()).some((j) => j.name === WATCHDOG_NAME)) return 'exists';
    await runCli(watchdogArgs());
    return 'added';
  } catch (e) {
    return `error: ${errorOf(e)}`;
  }
}

/** Removes the watchdog when no card is being built. Never throws. */
export async function removeWatchdog(): Promise<'removed' | 'none' | 'kept' | 'disabled' | `error: ${string}`> {
  if (listCards().some(building)) return 'kept';
  if (!buildsAvailable()) return 'disabled';
  try {
    const mine = (await jobs()).filter((j) => j.name === WATCHDOG_NAME);
    for (const j of mine) await runCli(['cron', 'rm', j.id, '--json']);
    return mine.length > 0 ? 'removed' : 'none';
  } catch (e) {
    return `error: ${errorOf(e)}`;
  }
}

/** What has changed when the saved state moves on: the step, the ledger, the items, the waivers, the confirmed questions, the blind solves. */
function signatureOf(card: LearnCard): string {
  const ledger = readLedgerFile(card.id);
  const confirmed = ledger.entries.reduce((n, e) => n + e.questions.filter((q) => q.confirmed).length, 0);
  const solved = card.items.filter((i) => solveState(i) !== 'unsolved').length;
  return [stepOf(card).kind, ledger.entries.length, card.topics.length, card.items.length, ledger.waived.length, confirmed, solved].join(':');
}
/** A note after `since` that the build wrote itself (not a begin, not the watchdog's). */
const progressSince = (card: LearnCard, since: string) =>
  card.progress.some((p) => p.at > since && !BEGIN_NOTES.includes(p.note) && !p.note.startsWith(TEND_NOTE));

export interface TendResult {
  checked: number;
  relaunched: { id: string; count: number; step: string; runs: number }[];
  failed: { id: string; step: string }[];
  waiting: { id: string; quietMinutes: number; why: string }[];
  watchdog: string | null;
}

/**
 * Looks at every card being built. One quiet for QUIET_MS with no run of its own scheduled or running gets a fresh
 * run, counted; a count that reaches TEND_MAX with no progress since fails the card. Removes the watchdog when no card
 * is being built.
 */
export async function tend(now = new Date()): Promise<TendResult> {
  const out: TendResult = { checked: 0, relaunched: [], failed: [], waiting: [], watchdog: null };
  const cards = listCards().filter(building);
  if (cards.length === 0 || !buildsAvailable()) {
    if (cards.length === 0) out.watchdog = await removeWatchdog();
    return out;
  }
  let listed: Job[] | null = null;
  for (const listed0 of cards) {
    out.checked++;
    // Leases run out here too, and runs launched that never began stop counting.
    let card: LearnCard;
    try {
      card = withCardLock(listed0.id, () => {
        const card = cardOrRefuse(listed0.id);
        settleSaved(card, now);
        return card;
      });
    } catch (e) {
      console.error(`learn tend: ${listed0.id}:`, errorOf(e));
      continue;
    }
    const heard = Math.max(Date.parse(lastHeard(card)) || 0, Date.parse(card.updatedAt ?? '') || 0, ledgerWrittenAt(card.id), Date.parse(card.tend?.at ?? '') || 0);
    const quietMinutes = Math.round((now.getTime() - heard) / 60_000);
    if (now.getTime() - heard < QUIET_MS) continue;
    // Waiting for his answer is not dead: no run is launched until he answers.
    if (stepKind(card) === 'wait-answer') {
      out.waiting.push({ id: card.id, quietMinutes, why: 'it waits for his answer' });
      continue;
    }
    // A run of its own still scheduled or running (a one-shot job is deleted after it runs): it is not dead, only quiet.
    try { listed ??= await jobs(); } catch { listed = []; }
    if (listed.some((j) => j.name === `Agentic Journal Learning Card ${card.id}` && (j.running || j.enabled))) {
      out.waiting.push({ id: card.id, quietMinutes, why: 'its run is still scheduled or running' });
      continue;
    }
    // No run of its own is scheduled or running: whatever its runs held, they hold no more.
    withCardLock(card.id, () => writeClaims(card.id, { version: 1, claims: [], scheduled: [] }));
    const sig = signatureOf(card);
    const step = stepOf(card).kind;
    const before = card.tend;
    const fresh = !before || before.sig !== sig || progressSince(card, before.at);
    const count = fresh ? 1 : before.count + 1;
    if (count > TEND_MAX) {
      changeCard(card.id, (c) => {
        c.status = 'failed';
        c.error = `The build stopped three times in a row at step ${step}.`;
        delete c.tend;
      }, now);
      out.failed.push({ id: card.id, step });
      continue;
    }
    changeCard(card.id, (c) => {
      c.tend = { count, at: now.toISOString(), sig };
      c.progress = [...c.progress, { at: now.toISOString(), note: `${TEND_NOTE} (${count} of ${TEND_MAX}): nothing was heard for ${quietMinutes} minutes at step ${step}.` }].slice(-40);
    }, now);
    const runs = await fillCard(card.id, now);
    if (runs.length > 0) out.relaunched.push({ id: card.id, count, step, runs: runs.length });
  }
  if (out.failed.length > 0) out.watchdog = await removeWatchdog();
  return out;
}
