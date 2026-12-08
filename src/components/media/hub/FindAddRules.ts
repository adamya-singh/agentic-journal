// The field's rules: what Return does with the text, which library titles it finds. Pure.
import { matchesQuery } from './derive';
import { typeWords } from './posters';
import type { HubTab, MediaTitle } from './types';

// The links the feed accepts (src/lib/media/feed-store.ts idFromUrl, which is server-only).
const YT_URL =
  /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;
const X_URL = /(?:x|twitter)\.com\/[^/]+\/status(?:es)?\/(\d+)/;
const IMDB_URL = /imdb\.com\/title\/(tt\d+)/;

/**
 * The text as a YouTube, X or IMDb link the feed accepts, with `https://` added when it was
 * left out; undefined for anything else.
 */
export function feedLink(text: string): string | undefined {
  const t = text.trim();
  if (!t || /\s/.test(t) || !(YT_URL.test(t) || X_URL.test(t) || IMDB_URL.test(t))) return undefined;
  const url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    new URL(url);
    return url;
  } catch {
    return undefined;
  }
}

/** Shortest text the show and film search takes (the server's rule). */
export const SEARCH_MIN = 2;

export type EnterDoes = 'none' | 'link' | 'search' | 'memory';

/**
 * What Return does: a link goes to the feed; several lines go to OpenClaw (add from memory, as
 * the old quick add took them); otherwise the Unwind tab searches shows and films, and every
 * other tab hands the text to OpenClaw.
 */
export function enterDoes(text: string, tab: HubTab): EnterDoes {
  const t = text.trim();
  if (!t) return 'none';
  if (feedLink(t)) return 'link';
  if (t.includes('\n')) return 'memory';
  if (tab === 'unwind') return t.length >= SEARCH_MIN ? 'search' : 'none';
  return 'memory';
}

/** The feed track a link joins: Unwind's on the Unwind tab, Pretrain's elsewhere. */
export const linkTrack = (tab: HubTab) => (tab === 'unwind' ? 'unwind' : 'pretrain');

/**
 * Up to `limit` titles in his library that match the text (title, year, genres), titles that
 * start with it first, otherwise in library order.
 */
export function libraryMatches(library: MediaTitle[], text: string, limit = 6): MediaTitle[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  return library
    .filter((t) => matchesQuery(t, q))
    .map((t, i) => ({ t, i, starts: t.title.toLowerCase().startsWith(q) ? 0 : 1 }))
    .sort((a, b) => a.starts - b.starts || a.i - b.i)
    .slice(0, limit)
    .map(({ t }) => t);
}


/** One fact under a title: the channel for a YouTube video, else year and type. */
export function titleFact(t: MediaTitle): string {
  if (t.source === 'youtube') return t.channel || 'YouTube';
  return [t.year, typeWords(t.type)].filter(Boolean).join(' · ');
}
