// The Media page's address: what a link can open it on, and what the page keeps in it while
// open. Pure (no React, no DOM), so the old routes' server redirects and the tests use it too.
import type { FeedFilter } from '@/lib/media/feed-store';
import type { CompassKind, FeedSource } from '@/lib/media/feed-types';
import type { HubTab, OpenSheet } from './types';

export type LibraryView = 'disk' | 'watchlist' | 'watching' | 'watched' | 'all';
export const LIBRARY_VIEW_IDS: readonly LibraryView[] = [
  'disk',
  'watchlist',
  'watching',
  'watched',
  'all',
];
export type FeedSourceChoice = FeedSource | 'all';

/** The feed controls of a tab that has a feed (Pretrain's whole tab, Unwind's clips). */
export interface FeedUrl {
  show: FeedFilter;
  source: FeedSourceChoice;
  /** Pretrain only: a compass the link asked for (otherwise his saved choice decides). */
  compass?: CompassKind;
  /** The Theater is open (a link opens it at the first item). */
  theater: boolean;
}
export type FeedTab = Exclude<HubTab, 'library'>;

export interface HubUrl {
  tab: HubTab;
  view: LibraryView;
  title?: string;
  sheet?: OpenSheet;
  feed: Record<FeedTab, FeedUrl>;
}

export const DEFAULT_FEED: FeedUrl = { show: 'queue', source: 'all', theater: false };

const TABS: readonly HubTab[] = ['pretrain', 'unwind', 'library'];
const SHEETS: readonly OpenSheet['name'][] = ['taste', 'youtube', 'files', 'services'];
const SHOWS: readonly FeedFilter[] = ['queue', 'voted', 'skipped'];
const SOURCES: readonly FeedSourceChoice[] = ['all', 'youtube', 'x', 'imdb'];
const COMPASSES: readonly CompassKind[] = ['long', 'short'];
/** The query keys the page owns; any other key in the address is left as it is. */
export const OWNED_KEYS = [
  'tab',
  'view',
  'title',
  'sheet',
  'arg',
  'show',
  'source',
  'compass',
  'theater',
] as const;

const oneOf = <T extends string>(v: string | null, list: readonly T[]): T | undefined =>
  v !== null && (list as readonly string[]).includes(v) ? (v as T) : undefined;

/** The feed controls a link carries. `show=queue` and `source=all` are the defaults. */
export function parseFeedUrl(p: URLSearchParams, tab: FeedTab): FeedUrl {
  const source = oneOf(p.get('source'), SOURCES) ?? 'all';
  return {
    show: oneOf(p.get('show'), SHOWS) ?? 'queue',
    // Films are not part of Unwind's clips.
    source: tab === 'unwind' && source === 'imdb' ? 'all' : source,
    compass: tab === 'pretrain' ? oneOf(p.get('compass'), COMPASSES) : undefined,
    theater: p.get('theater') === '1',
  };
}

/** Where the last tab he used is kept in the browser (read when the address names none). */
export const LAST_TAB_KEY = 'media-hub:tab';

/**
 * Read the address. Unknown or misspelt values fall back to the defaults. Without a `tab`, the
 * page opens on `lastTab` (the tab he used last), else Pretrain.
 */
export function parseHubUrl(search: string, lastTab?: string | null): HubUrl {
  const p = new URLSearchParams(search);
  const tab = oneOf(p.get('tab'), TABS) ?? oneOf(lastTab ?? null, TABS) ?? 'pretrain';
  const sheetName = oneOf(p.get('sheet'), SHEETS);
  const arg = p.get('arg') || undefined;
  return {
    tab,
    view: oneOf(p.get('view'), LIBRARY_VIEW_IDS) ?? 'disk',
    title: p.get('title') || undefined,
    sheet: sheetName ? { name: sheetName, ...(arg ? { arg } : {}) } : undefined,
    feed: {
      pretrain: tab === 'pretrain' ? parseFeedUrl(p, 'pretrain') : DEFAULT_FEED,
      unwind: tab === 'unwind' ? parseFeedUrl(p, 'unwind') : DEFAULT_FEED,
    },
  };
}

/**
 * The query string for the page's state, keeping keys it does not own from `current`. Defaults
 * are left out, and only the open tab's own keys are written (`view` on Library, the feed keys on
 * Pretrain and Unwind), so a plain /media stays plain.
 */
export function hubSearch(state: HubUrl, current = ''): string {
  const p = new URLSearchParams(current);
  for (const k of OWNED_KEYS) p.delete(k);
  if (state.tab !== 'pretrain') p.set('tab', state.tab);
  if (state.tab === 'library' && state.view !== 'disk') p.set('view', state.view);
  if (state.tab !== 'library') {
    const f = state.feed[state.tab];
    if (f.show !== 'queue') p.set('show', f.show);
    if (f.source !== 'all') p.set('source', f.source);
    if (state.tab === 'pretrain' && f.compass) p.set('compass', f.compass);
    if (f.theater) p.set('theater', '1');
  }
  if (state.title) p.set('title', state.title);
  if (state.sheet) {
    p.set('sheet', state.sheet.name);
    if (state.sheet.arg) p.set('arg', state.sheet.arg);
  }
  const qs = p.toString();
  return qs ? `?${qs}` : '';
}

/**
 * The compass the Pretrain tab starts on: the one a link names, else the one he last chose in
 * the tab's Compass select (`lens` in the saved preferences), else short-term. The old feed page
 * saved `compass` on every visit, so that field says nothing about a choice and is not read.
 */
export function startLens(linked: CompassKind | undefined, saved: unknown): CompassKind {
  if (linked) return linked;
  const lens = saved && typeof saved === 'object' ? (saved as { lens?: unknown }).lens : undefined;
  return lens === 'long' || lens === 'short' ? lens : 'short';
}

/** Short-term falls back to long-term while it cannot be used (not written, or not judged yet). */
export const usableLens = (lens: CompassKind, shortUsable: boolean | undefined): CompassKind =>
  lens === 'short' && shortUsable === false ? 'long' : lens;

/** The old routes, as server redirects to the one page, keeping what the old address meant. */
export type OldRoute = 'feed' | 'unwind' | 'taste';
type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export function redirectTarget(route: OldRoute, params: Params = {}): string {
  if (route === 'unwind') return '/media?tab=unwind';
  if (route === 'taste') return '/media?tab=unwind&sheet=taste';
  // /media/feed: ?track=unwind was Unwind's clips; view=theater opened the Theater; filter,
  // source and compass were the feed's controls.
  const unwind = first(params.track) === 'unwind';
  const tab: FeedTab = unwind ? 'unwind' : 'pretrain';
  const old = new URLSearchParams();
  const filter = first(params.filter);
  const source = first(params.source);
  const compass = first(params.compass);
  if (filter) old.set('show', filter);
  if (source) old.set('source', source);
  if (compass) old.set('compass', compass);
  if (first(params.view) === 'theater') old.set('theater', '1');
  const feed = parseFeedUrl(old, tab);
  const p = new URLSearchParams({ tab });
  if (feed.show !== 'queue') p.set('show', feed.show);
  if (feed.source !== 'all') p.set('source', feed.source);
  if (feed.compass) p.set('compass', feed.compass);
  if (feed.theater) p.set('theater', '1');
  return `/media?${p}`;
}
