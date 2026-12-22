import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '@/lib/types';
import { readJobListings } from './job-store-utils';

// An employer email whose company is certain and whose posting is not: the Journal acted on its best guess
// (posting-guess.ts). What is still open about that, read for the task's notes, its workspace and the application.

/** What a guessed email asks of him; each kind has its own task, so its own question. */
export type GuessKind = 'assessment' | 'interview' | 'offer';

export function guessKindOf(update: Pick<JobEmployerUpdate, 'stage' | 'eventKind'>): GuessKind | null {
  if (update.eventKind === 'assessment-reminder') return 'assessment';
  return update.stage === 'assessment' || update.stage === 'interview' || update.stage === 'offer' ? update.stage : null;
}

/** The emails on an application whose posting nobody has confirmed yet. */
export const openGuesses = (application: Pick<JobApplicationRecord, 'employerUpdates'>, kind: GuessKind): JobEmployerUpdate[] =>
  (application.employerUpdates ?? []).filter((update) => update.postingGuess && !update.postingGuess.settled && guessKindOf(update) === kind);

/** The other postings those emails could be for, in the order they were named. */
export function guessedOthers(application: Pick<JobApplicationRecord, 'listingId' | 'employerUpdates'>, kind: GuessKind, listings?: JobListing[]): JobListing[] {
  const ids = new Set(openGuesses(application, kind).flatMap((update) => update.postingGuess!.others));
  ids.delete(application.listingId);
  if (ids.size === 0) return [];
  const all = listings ?? readJobListings().listings;
  return [...ids].flatMap((id) => all.find((listing) => listing.id === id) ?? []);
}

/** A posting's name among others: its title, with its place when another one has the same title. */
export function postingName(listing: Pick<JobListing, 'id' | 'positionTitle' | 'location'>, among: Pick<JobListing, 'id' | 'positionTitle'>[]): string {
  const twin = among.some((one) => one.id !== listing.id && one.positionTitle === listing.positionTitle);
  return twin && listing.location ? `${listing.positionTitle} (${listing.location})` : listing.positionTitle;
}

/** The line a task's notes carry while its posting is a guess; none once it is confirmed or moved. */
export function guessNote(application: Pick<JobApplicationRecord, 'listingId' | 'employerUpdates'>, kind: GuessKind): string[] {
  if (openGuesses(application, kind).length === 0) return [];
  const listings = readJobListings().listings;
  const others = guessedOthers(application, kind, listings);
  if (others.length === 0) return [];
  const among = [...others, ...listings.filter((listing) => listing.id === application.listingId)];
  return [`- **The posting is a guess:** the email does not say which one it is for. This could also be for: ${others.map((listing) => postingName(listing, among)).join('; ')}`];
}
