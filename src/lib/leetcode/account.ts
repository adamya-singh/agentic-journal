// His public LeetCode profile: the recent submissions it lists, read from LeetCode's GraphQL endpoint (the REST one
// is behind Cloudflare). No login: only what anyone can see on his profile. Never throws; a failure is kept as
// account.error in plain words.
//
// What the endpoint answered on Dec 3 2026 (both queries public, timestamps in seconds as strings; an unknown
// username gives an empty list, not an error):
//   {"data":{"recentSubmissionList":[{"title":"Two Sum","titleSlug":"two-sum","timestamp":"1795320440","statusDisplay":"Accepted","lang":"java"}]}}
//   {"data":{"recentAcSubmissionList":[{"id":"2201018865","title":"Two Sum","titleSlug":"two-sum","timestamp":"1795320440"}]}}
import { PracticeError } from '../practice/error.ts';
import type { AccountRecord, TrackAccount } from '../practice/track.ts';
import type { AccountSubmission } from '../practice/types.ts';

const ENDPOINT = 'https://leetcode.com/graphql';
const TIMEOUT_MS = 10_000;
const LIMIT = 20;

const ALL = `query recent($username: String!, $limit: Int!) {
  recentSubmissionList(username: $username, limit: $limit) { title titleSlug timestamp statusDisplay lang }
}`;
const ACCEPTED = `query recentAc($username: String!, $limit: Int!) {
  recentAcSubmissionList(username: $username, limit: $limit) { id title titleSlug timestamp }
}`;

type Raw = { title?: unknown; titleSlug?: unknown; timestamp?: unknown; statusDisplay?: unknown; lang?: unknown };
class Refused extends Error {}

async function ask(query: string, field: string, username: string): Promise<Raw[]> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({ query, variables: { username, limit: LIMIT } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new Error(timedOut ? 'LeetCode did not answer within 10 seconds.' : 'LeetCode could not be reached.');
  }
  if (!response.ok) {
    if (response.status === 403 || response.status === 429) throw new Refused(`LeetCode refused the request (HTTP ${response.status}).`);
    throw new Error(`LeetCode answered with an error (HTTP ${response.status}).`);
  }
  const body = await response.json().catch(() => null) as { data?: Record<string, unknown> | null; errors?: { message?: string }[] } | null;
  const list = body?.data?.[field];
  if (Array.isArray(list)) return list as Raw[];
  const said = body?.errors?.[0]?.message;
  throw new Refused(said ? `LeetCode refused the request: ${said}` : 'LeetCode answered with something unexpected.');
}

const toSubmission = (raw: Raw, accepted: boolean): AccountSubmission | null => {
  const seconds = Number(raw.timestamp);
  if (typeof raw.titleSlug !== 'string' || !raw.titleSlug || !Number.isFinite(seconds)) return null;
  return {
    slug: raw.titleSlug,
    title: typeof raw.title === 'string' ? raw.title : raw.titleSlug,
    at: new Date(seconds * 1000).toISOString(),
    status: accepted ? 'Accepted' : typeof raw.statusDisplay === 'string' ? raw.statusDisplay : '',
    lang: typeof raw.lang === 'string' ? raw.lang : '',
  };
};

/** His LeetCode username in a name or a profile address ('' forgets it). */
function parseUsername(input: string): string {
  let name = String(input ?? '').trim();
  const fromUrl = name.match(/leetcode\.com\/(?:u\/)?([^/?#\s]+)/i);
  if (fromUrl) name = fromUrl[1]!;
  name = name.replace(/^@/, '');
  if (name && !/^[A-Za-z0-9_.-]{1,40}$/.test(name)) throw new PracticeError('That does not look like a LeetCode username: letters, digits, "_", "-" and "." only.');
  return name;
}

let running: Promise<void> | null = null;

/**
 * Reads his recent submissions and records them. Without a username it does nothing; LEETCODE_ACCOUNT_DISABLED=1
 * keeps it off the network (test instances). One sync at a time: a call while one runs waits for that one.
 */
function syncAccount(record: AccountRecord, now = new Date()): Promise<void> {
  running ??= run(record, now).finally(() => { running = null; });
  return running;
}

/** LeetCode's public profile, as the practice store reads it (the LEETCODE track's `account`). */
export const LEETCODE_ACCOUNT: TrackAccount = { parseUsername, sync: syncAccount };

async function run({ readStore, recordAccount }: AccountRecord, now: Date): Promise<void> {
  try {
    const username = readStore().username;
    if (!username || process.env.LEETCODE_ACCOUNT_DISABLED === '1') return;
    let submissions: AccountSubmission[];
    let shows: 'all' | 'accepted' = 'all';
    try {
      submissions = (await ask(ALL, 'recentSubmissionList', username)).map((r) => toSubmission(r, false)).filter((s): s is AccountSubmission => s !== null);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      submissions = (await ask(ACCEPTED, 'recentAcSubmissionList', username)).map((r) => toSubmission(r, true)).filter((s): s is AccountSubmission => s !== null);
      shows = 'accepted';
    }
    const empty = submissions.length === 0 && readStore().account.submissions.length === 0;
    recordAccount(submissions, empty ? `LeetCode lists no recent submissions for "${username}". If you have solved problems, check the username.` : null, now, shows);
  } catch (e) {
    try {
      recordAccount(null, e instanceof Error ? e.message : 'LeetCode could not be read.', now);
    } catch (inner) {
      console.error('LeetCode sync could not be recorded:', inner);
    }
  }
}
