import {
  linkKey, notEntryLevel, placeOf, roleKey, usLocationsIn,
  type WideNetCandidate, type WideNetSelection,
} from '@/lib/job-wide-net';
import type { JobListing } from '@/lib/types';

/**
 * Y Combinator's own jobs board as a second feed for the job search's intake. The board's public
 * pages (ycombinator.com/jobs/role/…) carry their postings as JSON in the page, about thirty to
 * fifty each and a different sample on each load, so the Journal reads a handful of pages on every
 * check and collects the board over time. This file is the pure part: reading a page and the first
 * cut (full time, engineering or science, new grads welcome, in the US, still tended). The fetch
 * is in src/app/api/jobs/wide-net/store.ts; OpenClaw screens and judges these with everything else.
 */

export const YC_JOBS_ORIGIN = 'https://www.ycombinator.com';
export const YC_SOURCE_NAME = 'Y Combinator';
/** The pages one check reads. Each is a sample of the board, so the hubs are asked for by name. */
export const YC_JOBS_PAGES = [
  '/jobs/role/software-engineer',
  '/jobs/role/software-engineer/new-york',
  '/jobs/role/software-engineer/san-francisco',
  '/jobs/role/software-engineer/remote',
  '/jobs/role/science',
];
/**
 * A startup keeps one posting up for a long time, so its age says little. A posting is left out
 * only when it is older than this and nobody at the company has been active on it since.
 */
export const YC_MAX_QUIET_DAYS = 90;

export interface YcPosting {
  id?: unknown;
  title?: unknown;
  url?: unknown;
  location?: unknown;
  type?: unknown;
  role?: unknown;
  roleSpecificType?: unknown;
  salaryRange?: unknown;
  minExperience?: unknown;
  companyName?: unknown;
  companyBatchName?: unknown;
  companyOneLiner?: unknown;
  /** How long ago, in words: "9 days", "about 2 months", "over 1 year". */
  createdAt?: unknown;
  lastActive?: unknown;
}

const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" };
const unescapeHtml = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return ENTITIES[String(name).toLowerCase()] ?? whole;
  });

/** The postings a YC jobs page carries. Throws when the page no longer has them where they were. */
export function parseYcJobsPage(html: string): YcPosting[] {
  const match = /data-page="([^"]+)"/.exec(html);
  if (!match) throw new Error('The Y Combinator jobs page has no posting data any more');
  const page = JSON.parse(unescapeHtml(match[1])) as { props?: { jobPostings?: unknown } };
  const postings = page.props?.jobPostings;
  if (!Array.isArray(postings)) throw new Error('The Y Combinator jobs page has no posting list any more');
  return postings as YcPosting[];
}

/** "9 days", "about 2 months", "over 1 year" → days. Unknown wording is `null`. */
export function ycAgeDays(ago: unknown): number | null {
  if (typeof ago !== 'string') return null;
  const match = /(\d+)\s*(minute|hour|day|week|month|year)/i.exec(ago);
  if (!match) return null;
  const perUnit = { minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 }[match[2].toLowerCase()] ?? 0;
  return Number(match[1]) * perUnit;
}

/** The board's places ("San Francisco, CA, US / Remote (US)") as the US ones the intake's place rules read. */
export const ycUsLocations = usLocationsIn;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * The first cut for the YC board, the twin of `selectWideNetCandidates`: full time, engineering or
 * science, open to new grads, in the US, still tended, not already in `existing` and not one the
 * title screen called not software. New York and the Bay Area first, then newest first.
 */
export function selectYcCandidates(
  postings: YcPosting[],
  existing: Pick<JobListing, 'company' | 'positionTitle' | 'link'>[],
  options: { now: number; limit: number; notSoftware?: ReadonlySet<string> },
): WideNetSelection {
  const skipped = { closed: 0, notSoftware: 0, clearance: 0, old: 0, outsideUs: 0, level: 0, duplicate: 0, overLimit: 0 };
  const links = new Set(existing.map((listing) => linkKey(listing.link)));
  const roles = new Set(existing.map(roleKey));
  const seen = new Set<string>();
  const picked: { candidate: WideNetCandidate; ageDays: number }[] = [];

  for (const posting of postings) {
    const company = text(posting.companyName);
    const title = text(posting.title);
    const path = text(posting.url);
    // The same posting comes back on several pages.
    if (seen.has(path)) continue;
    seen.add(path);
    if (!company || !title || !path.startsWith('/companies/') || text(posting.type) !== 'Full-time') {
      skipped.closed += 1;
      continue;
    }
    const link = `${YC_JOBS_ORIGIN}${path}`;
    const role = text(posting.role);
    if ((role !== 'eng' && role !== 'science') || options.notSoftware?.has(linkKey(link))) {
      skipped.notSoftware += 1;
      continue;
    }
    // "Any (new grads ok)" is the board's own mark; a posting that names no experience is kept for the judge.
    const experience = text(posting.minExperience);
    if (notEntryLevel(title) || (experience !== '' && !/new grads? ok|^any\b/i.test(experience))) {
      skipped.level += 1;
      continue;
    }
    const usLocations = ycUsLocations(text(posting.location));
    if (usLocations.length === 0) {
      skipped.outsideUs += 1;
      continue;
    }
    const created = ycAgeDays(posting.createdAt);
    const active = ycAgeDays(posting.lastActive);
    if (Math.min(created ?? Infinity, active ?? Infinity) > YC_MAX_QUIET_DAYS) {
      skipped.old += 1;
      continue;
    }
    const batch = text(posting.companyBatchName);
    const oneLiner = text(posting.companyOneLiner);
    const kind = text(posting.roleSpecificType);
    const candidate: WideNetCandidate = {
      company,
      companySummary: oneLiner
        ? `${oneLiner.replace(/\.$/, '')}${batch ? ` (YC ${batch})` : ''}.`
        : 'Company description not available yet.',
      positionTitle: title,
      location: usLocations.length > 3
        ? `${usLocations.slice(0, 3).join('; ')} +${usLocations.length - 3} more`
        : usLocations.join('; '),
      applicationCategories: ['new-grad'],
      track: 'wide',
      status: 'saved',
      salary: text(posting.salaryRange) || 'not listed',
      link,
      source: { name: YC_SOURCE_NAME, link: `${YC_JOBS_ORIGIN}/jobs` },
      notes: `Wide net: from Y Combinator's jobs board${batch ? ` (${batch})` : ''}.`,
      ...(created !== null ? { postedDate: new Date(options.now - created * 86_400_000).toISOString().slice(0, 10) } : {}),
      place: placeOf(usLocations),
      ...(kind ? { category: kind } : {}),
    };
    if (links.has(linkKey(link)) || roles.has(roleKey(candidate))) {
      skipped.duplicate += 1;
      continue;
    }
    links.add(linkKey(link));
    roles.add(roleKey(candidate));
    picked.push({ candidate, ageDays: created ?? YC_MAX_QUIET_DAYS });
  }

  picked.sort(
    (first, second) =>
      Number(second.candidate.place === 'hub') - Number(first.candidate.place === 'hub') || first.ageDays - second.ageDays,
  );
  const limit = Math.max(0, options.limit);
  skipped.overLimit = Math.max(0, picked.length - limit);
  return { candidates: picked.slice(0, limit).map((entry) => entry.candidate), skipped };
}
