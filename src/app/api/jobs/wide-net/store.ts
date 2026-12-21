import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import {
  linkKey, roleKey, selectOfferedCandidates, selectWideNetCandidates,
  WIDE_NET_FEED_URL, WIDE_NET_JUDGE_PER_RUN, WIDE_NET_QUEUE_TARGET, WIDE_NET_SCREEN_PER_RUN, WIDE_NET_SOURCE,
  WIDE_NET_TURNED_DOWN_KEEP_DAYS,
  type OfferOutcome, type WideNetCandidate, type WideNetFeedEntry, type WideNetOffer, type WideNetRun, type WideNetState,
  type WideNetTurnedDown,
} from '@/lib/job-wide-net';
import { parseYcJobsPage, selectYcCandidates, YC_JOBS_ORIGIN, YC_JOBS_PAGES, type YcPosting } from '@/lib/job-yc-feed';
import { deployHoldsWorker } from '@/lib/deploy-hold';
import type { JobListing } from '@/lib/types';
import {
  isCompanyOnCooldown,
  isYcListing,
  isYcPaused,
  readActiveCompanyCooldowns,
  readJobApplicationsStore,
  type ActiveCompanyCooldown,
} from '../application-store-utils';
import { wakeJobApplicationWorkerIfEnabled } from '../application-worker-utils';
import { readJobListings, writeJobListings } from '../job-store-utils';
import { cliJudgeDeps, judgeWideNetPostings, screenWideNetPostings, type JudgeDeps } from './judge';

const stateFile = () => path.join(jobsDataDir(), 'wide-net.json');
/** The feed is checked a few times a day; it changes daily. */
const RUN_EVERY_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 60_000;

export function readWideNetState(): WideNetState {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf-8')) as Partial<WideNetState>;
    return {
      enabled: parsed.enabled !== false,
      ...(parsed.lastRun ? { lastRun: parsed.lastRun } : {}),
      ...(parsed.turnedDown && typeof parsed.turnedDown === 'object' ? { turnedDown: parsed.turnedDown } : {}),
      ...(parsed.offered && typeof parsed.offered === 'object' ? { offered: parsed.offered } : {}),
      ...(parsed.screened && typeof parsed.screened === 'object' ? { screened: parsed.screened } : {}),
    };
  } catch {
    return { enabled: true };
  }
}

export function writeWideNetState(state: WideNetState): void {
  writeJsonFileAtomic(stateFile(), state);
}

/**
 * Wide-net postings the worker has not started yet. While Y Combinator is paused or a company is
 * on cooldown its postings are not counted: the worker will not start them, and they would hold
 * the queue full for every other source.
 */
export function countWideNetWaiting(listings: JobListing[]): number {
  const applications = readJobApplicationsStore().applications;
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns();
  return listings.filter(
    (listing) =>
      listing.track === 'wide' &&
      (listing.status === 'saved' || listing.status === 'starred') &&
      (applications[listing.id]?.status ?? 'unstarted') === 'unstarted' &&
      !isPostingPaused(ycPaused, companyCooldowns, listing),
  ).length;
}

/** A Y Combinator posting while YC is paused, or any posting from a company on cooldown: not offered, judged, or added. */
const isPostingPaused = (
  ycPaused: boolean,
  companyCooldowns: ReadonlyMap<string, ActiveCompanyCooldown>,
  posting: Parameters<typeof isYcListing>[0] & { company?: string },
) => (ycPaused && isYcListing(posting)) || isCompanyOnCooldown(posting.company, companyCooldowns);

async function fetchFeed(): Promise<WideNetFeedEntry[]> {
  const response = await fetch(WIDE_NET_FEED_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: 'no-store' });
  if (!response.ok) throw new Error(`The SimplifyJobs feed answered ${response.status}`);
  const feed: unknown = await response.json();
  if (!Array.isArray(feed)) throw new Error('The SimplifyJobs feed is not a list any more');
  return feed as WideNetFeedEntry[];
}

/**
 * Y Combinator's jobs board, a few public pages one after another. A page that fails is passed
 * over; only all of them failing is an error.
 */
async function fetchYcPostings(): Promise<YcPosting[]> {
  const postings: YcPosting[] = [];
  let failure: unknown;
  for (const page of YC_JOBS_PAGES) {
    try {
      const response = await fetch(`${YC_JOBS_ORIGIN}${page}`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS / 2), cache: 'no-store',
        headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' },
      });
      if (!response.ok) throw new Error(`The Y Combinator jobs board answered ${response.status}`);
      postings.push(...parseYcJobsPage(await response.text()));
    } catch (error) {
      failure = error;
    }
  }
  if (postings.length === 0 && failure) throw failure;
  return postings;
}

let running: Promise<WideNetRun> | null = null;

/** A check is under way (the feed is being read or OpenClaw is judging). */
export const isWideNetRunning = () => running !== null;

function asListing(candidate: Omit<WideNetCandidate, 'place'>, at: string): JobListing {
  const listing = { ...candidate, id: randomUUID(), savedAt: at, statusHistory: [], createdAt: at, updatedAt: at };
  // The feed's category was only a hint for the title screen.
  delete listing.category;
  return listing;
}

/** Turned-down postings, without the ones too old to still be in the feed's recent window. */
function keptTurnedDown(turnedDown: WideNetState['turnedDown'], now: number): Record<string, WideNetTurnedDown> {
  const oldest = now - WIDE_NET_TURNED_DOWN_KEEP_DAYS * 86_400_000;
  return Object.fromEntries(Object.entries(turnedDown ?? {}).filter(([, entry]) => Date.parse(entry.at) >= oldest));
}

/** The title screen's answers, kept as long as a turned-down posting is. */
function keptScreened(screened: WideNetState['screened'], now: number): NonNullable<WideNetState['screened']> {
  const oldest = now - WIDE_NET_TURNED_DOWN_KEEP_DAYS * 86_400_000;
  return Object.fromEntries(Object.entries(screened ?? {}).filter(([, entry]) => Date.parse(entry.at) >= oldest));
}

const known = (listings: JobListing[], turnedDown: Record<string, WideNetTurnedDown>) => [
  ...listings,
  ...Object.values(turnedDown).map((entry) => ({ company: entry.company, positionTitle: entry.title, link: entry.link })),
];

/**
 * One check: take the postings searches handed in and the new ones in the feed, have OpenClaw screen
 * their titles for software and ML roles, then judge those, save the ones it puts in a search and
 * remember the ones it turns down. One run at a time; a failed run is recorded, not thrown.
 */
export function runWideNetImport(
  trigger: WideNetRun['trigger'],
  loadFeed: () => Promise<WideNetFeedEntry[]> = fetchFeed,
  judge: JudgeDeps = cliJudgeDeps,
  // A caller that brings its own feed (a test) does not reach out to Y Combinator either.
  loadYc: () => Promise<YcPosting[]> = loadFeed === fetchFeed ? fetchYcPostings : async () => [],
): Promise<WideNetRun> {
  running ??= (async () => {
    const at = new Date().toISOString();
    let run: WideNetRun;
    let turnedDown = keptTurnedDown(readWideNetState().turnedDown, Date.now());
    const settled = new Set<string>();
    const newlyScreened: NonNullable<WideNetState['screened']> = {};
    // While Y Combinator is paused its board is not read and its handed-in postings wait untouched.
    // Companies on cooldown in review-holds.json are skipped the same way until their cooldown lifts.
    const ycPaused = isYcPaused();
    const companyCooldowns = readActiveCompanyCooldowns();
    try {
      if (!judge.available()) throw new Error('OpenClaw is not available to judge postings, so nothing was added');
      // A feed that is down does not hold up what the searches handed in.
      let feedError: string | undefined;
      const feed = await loadFeed().catch((error) => {
        feedError = error instanceof Error ? error.message : 'The SimplifyJobs feed could not be read';
        return [] as WideNetFeedEntry[];
      });
      let ycError: string | undefined;
      const ycPostings = ycPaused ? [] : await loadYc().catch((error) => {
        ycError = error instanceof Error ? error.message : 'The Y Combinator jobs board could not be read';
        return [] as YcPosting[];
      });
      const before = readJobListings().listings;
      // With the wide net's queue full nothing is judged: a pass would have nowhere to go and be judged again.
      const wideHasRoom = WIDE_NET_QUEUE_TARGET - countWideNetWaiting(before) > 0;
      const allOffered = Object.values(readWideNetState().offered ?? {});
      const offered = wideHasRoom ? allOffered.filter((candidate) => !isPostingPaused(ycPaused, companyCooldowns, candidate)) : [];
      if (feedError && offered.length === 0 && ycPostings.length === 0) throw new Error(feedError);
      const screened = keptScreened(readWideNetState().screened, Date.now());
      const notSoftware = new Set(Object.entries(screened).filter(([, entry]) => !entry.software).map(([key]) => key));
      const asKnown = (candidate: WideNetCandidate) => ({ company: candidate.company, positionTitle: candidate.positionTitle, link: candidate.link });
      // Paused YC / cooldown postings still count as known, so the feed does not bring the same role in another way.
      const alreadyKnown = known(before, turnedDown).concat((wideHasRoom ? allOffered : offered).map(asKnown));
      // The YC board is small and goes first, so the long SimplifyJobs feed does not crowd it out.
      const { candidates: fromYcAll, skipped: ycSkipped } = selectYcCandidates(
        ycPostings, alreadyKnown, { now: Date.now(), limit: wideHasRoom ? WIDE_NET_SCREEN_PER_RUN : 0, notSoftware },
      );
      const fromYc = fromYcAll.filter((candidate) => !isPostingPaused(ycPaused, companyCooldowns, candidate));
      const { candidates: fromFeedAll, skipped } = selectWideNetCandidates(
        feed, alreadyKnown.concat(fromYc.map(asKnown)),
        { now: Date.now(), limit: wideHasRoom ? WIDE_NET_SCREEN_PER_RUN : 0, notSoftware },
      );
      // A feed entry that links to Y Combinator's board or belongs to a company on cooldown is skipped too.
      const fromFeed = fromFeedAll.filter((candidate) => !isPostingPaused(ycPaused, companyCooldowns, candidate));
      for (const reason of Object.keys(skipped) as (keyof typeof skipped)[]) skipped[reason] += ycSkipped[reason];
      // Titles first: OpenClaw says which of the ones it has not seen are software or ML roles.
      const pool = [...offered, ...fromYc, ...fromFeed];
      const screen = await screenWideNetPostings(
        pool
          .filter((candidate) => !screened[linkKey(candidate.link)])
          .slice(0, WIDE_NET_SCREEN_PER_RUN)
          .map((candidate) => ({
            key: linkKey(candidate.link), company: candidate.company, title: candidate.positionTitle,
            ...(candidate.category ? { category: candidate.category } : {}),
          })),
        judge,
      );
      for (const [key, software] of Object.entries(screen.software)) newlyScreened[key] = screened[key] = { software, at };
      // A handed-in posting that is not software leaves the waiting list; one from the feed is just remembered.
      for (const candidate of offered) if (screened[linkKey(candidate.link)]?.software === false) settled.add(linkKey(candidate.link));
      const candidates = pool.filter((candidate) => screened[linkKey(candidate.link)]?.software).slice(0, WIDE_NET_JUDGE_PER_RUN);
      const outcome = await judgeWideNetPostings(
        candidates.map((candidate) => ({
          key: linkKey(candidate.link), company: candidate.company, title: candidate.positionTitle,
          location: candidate.location, link: candidate.link, place: candidate.place,
          ...(candidate.source.name !== WIDE_NET_SOURCE.name ? { source: candidate.source.name } : {}),
        })),
        judge,
      );

      // Judging takes minutes. Read the box and the state again so nothing saved meanwhile is written over.
      const data = readJobListings();
      turnedDown = keptTurnedDown(readWideNetState().turnedDown, Date.now());
      const links = new Set(data.listings.map((listing) => linkKey(listing.link)));
      const roles = new Set(data.listings.map(roleKey));
      let room = WIDE_NET_QUEUE_TARGET - countWideNetWaiting(data.listings);
      const added: JobListing[] = [];
      let rejected = 0;
      let unjudged = 0;
      for (const { place, ...candidate } of candidates) {
        const key = linkKey(candidate.link);
        const verdict = outcome.verdicts[key];
        const unread = verdict?.read ? '' : ' (Judged without reading the posting.)';
        if (!verdict) {
          unjudged += 1;
        } else if (verdict.verdict === 'skip') {
          rejected += 1;
          settled.add(key);
          turnedDown[key] = {
            company: candidate.company, title: candidate.positionTitle, location: candidate.location, link: candidate.link,
            place, source: candidate.source.name, ...(candidate.postedDate ? { postedDate: candidate.postedDate } : {}),
            ...(verdict.about ? { about: verdict.about } : {}), reason: verdict.reason, read: verdict.read, at,
          };
        } else if (links.has(key) || roles.has(roleKey(candidate))) {
          settled.add(key);
        } else if (verdict.verdict === 'focus' || room > 0) {
          // A wide-net pass with no room left is not recorded: a later check judges it again.
          if (verdict.verdict === 'wide') room -= 1;
          settled.add(key);
          links.add(key);
          roles.add(roleKey(candidate));
          added.push(asListing({
            ...candidate,
            track: verdict.verdict,
            ...(verdict.about ? { companySummary: verdict.about } : {}),
            notes: verdict.verdict === 'focus'
              ? `${verdict.reason}${unread}\nPros: ${verdict.pros}\nCons: ${verdict.cons}`
              : `Wide net: ${verdict.reason}${unread}`,
          }, at));
        }
      }
      if (added.length > 0) {
        data.listings.unshift(...added);
        writeJobListings(data);
        await wakeJobApplicationWorkerIfEnabled().catch((error) => console.error('Wide net worker wake failed:', error));
      }
      const addedToFocus = added.filter((listing) => listing.track === 'focus').length;
      const error = outcome.error && Object.keys(outcome.verdicts).length === 0
        ? `OpenClaw could not judge the postings: ${outcome.error}`
        : screen.error && Object.keys(screen.software).length === 0
          ? `OpenClaw could not screen the postings: ${screen.error}`
          : feedError ?? ycError;
      run = {
        at, trigger, added: added.length - addedToFocus, addedToFocus,
        screenedOut: Object.values(newlyScreened).filter((entry) => !entry.software).length, turnedDown: rejected, unjudged,
        waiting: countWideNetWaiting(data.listings), skipped, ...(error ? { error } : {}),
      };
    } catch (error) {
      run = {
        at, trigger, added: 0, waiting: countWideNetWaiting(readJobListings().listings),
        error: error instanceof Error ? error.message : 'The wide-net check failed',
      };
    }
    const latest = readWideNetState();
    writeWideNetState({
      ...latest, lastRun: run, turnedDown,
      screened: { ...keptScreened(latest.screened, Date.now()), ...newlyScreened },
      offered: Object.fromEntries(Object.entries(latest.offered ?? {}).filter(([key]) => !settled.has(key))),
    });
    return run;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** A handed-in posting waits this long at most before a check judges it, when the finder is on. */
const OFFER_RUN_AFTER_MS = 10 * 60 * 1000;
/** Handed-in postings that may wait at once; a search that hands in more is told the rest did not fit. */
const OFFERED_MAX = 400;

/**
 * A search hands in postings it found and did not keep. Each goes through the first cut and then
 * waits to be judged with everything else. Returns what became of each, in the order given:
 * while Y Combinator is paused a YC posting is refused as `paused`.
 */
export function offerPostings(offers: WideNetOffer[]): { outcomes: (OfferOutcome | 'queue-full' | 'paused')[]; waiting: number } {
  const state = readWideNetState();
  const offered = { ...(state.offered ?? {}) };
  const waiting = Object.values(offered).map((candidate) => ({ company: candidate.company, positionTitle: candidate.positionTitle, link: candidate.link }));
  const turnedDown = keptTurnedDown(state.turnedDown, Date.now());
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns();
  const isPaused = (offer: WideNetOffer) =>
    isPostingPaused(ycPaused, companyCooldowns, { company: offer.company, link: offer.link, source: { name: offer.source.trim() } });
  const { candidates, outcomes } = selectOfferedCandidates(
    offers.filter((offer) => !isPaused(offer)), known(readJobListings().listings, turnedDown).concat(waiting),
  );
  const accepted = [...candidates];
  const open = [...outcomes];
  const result = offers.map((offer): OfferOutcome | 'queue-full' | 'paused' => {
    if (isPaused(offer)) return 'paused';
    const outcome = open.shift()!;
    if (outcome !== 'accepted') return outcome;
    const candidate = accepted.shift()!;
    if (Object.keys(offered).length >= OFFERED_MAX) return 'queue-full';
    offered[linkKey(candidate.link)] = candidate;
    return 'accepted';
  });
  writeWideNetState({ ...readWideNetState(), offered });
  return { outcomes: result, waiting: Object.keys(offered).length };
}

/** Adamya overrides the judge: a turned-down posting is saved to the wide net after all. */
export async function addTurnedDownPosting(key: string): Promise<boolean> {
  const state = readWideNetState();
  const entry = state.turnedDown?.[key];
  if (!entry) return false;
  const at = new Date().toISOString();
  const data = readJobListings();
  if (!data.listings.some((listing) => linkKey(listing.link) === key)) {
    data.listings.unshift(asListing({
      company: entry.company, companySummary: entry.about ?? 'Company description not available yet.',
      positionTitle: entry.title, location: entry.location, applicationCategories: ['new-grad'], track: 'wide',
      status: 'saved', salary: 'not listed', link: entry.link,
      source: entry.source && entry.source !== WIDE_NET_SOURCE.name ? { name: entry.source, link: entry.link } : WIDE_NET_SOURCE,
      notes: `Wide net: added by Adamya after OpenClaw turned it down (${entry.reason})`,
      ...(entry.postedDate ? { postedDate: entry.postedDate } : {}),
    }, at));
    writeJobListings(data);
    await wakeJobApplicationWorkerIfEnabled().catch((error) => console.error('Wide net worker wake failed:', error));
  }
  const latest = readWideNetState();
  writeWideNetState({
    ...latest,
    turnedDown: Object.fromEntries(Object.entries(latest.turnedDown ?? {}).filter(([entryKey]) => entryKey !== key)),
  });
  return true;
}

export async function runWideNetImportIfDue(): Promise<void> {
  const state = readWideNetState();
  if (!state.enabled || process.env.JOB_WIDE_NET_DISABLED === '1') return;
  // Postings a search handed in are judged within minutes; the feed alone is checked a few times a day.
  // Paused Y Combinator postings are not waiting on a check.
  const ycPaused = isYcPaused();
  const companyCooldowns = readActiveCompanyCooldowns();
  const offersWaiting =
    Object.values(state.offered ?? {}).some((candidate) => !isPostingPaused(ycPaused, companyCooldowns, candidate)) &&
    countWideNetWaiting(readJobListings().listings) < WIDE_NET_QUEUE_TARGET;
  if (state.lastRun && Date.now() - Date.parse(state.lastRun.at) < (offersWaiting ? OFFER_RUN_AFTER_MS : RUN_EVERY_MS)) return;
  // A queued deploy is about to stop the gateway; a judging turn started now would be cut off.
  if (deployHoldsWorker()) return;
  await runWideNetImport(offersWaiting ? 'offer' : 'schedule');
}
