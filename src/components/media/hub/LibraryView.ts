// Pure rules of the Library tab: which titles each view shows, how Watched groups by tier, how
// the On disk view sorts download requests, and the words of its lines. Nothing here fetches or
// touches the DOM, so scripts/media-library-view.test.ts can check it.
import { ACQUISITION_LABELS, type AcquisitionState } from '@/lib/media/acquisition-types';
import { TIERS, TIER_LABEL } from '@/lib/media/ranking';
import { byRank, matchesFormat, matchesQuery } from './derive';
import { typeWords } from './posters';
import type {
  Acquisition,
  AcquisitionView,
  MediaFormat,
  MediaTitle,
  RankedTitle,
  Tier,
} from './types';
import type { LibraryView } from './url';

export type { LibraryView };
export const LIBRARY_VIEWS: { id: LibraryView; label: string }[] = [
  { id: 'disk', label: 'On disk' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'watching', label: 'Watching' },
  { id: 'watched', label: 'Watched' },
  { id: 'all', label: 'All' },
];
export const isLibraryView = (v: string | null): v is LibraryView =>
  LIBRARY_VIEWS.some((x) => x.id === v);

export type Marked = 'all' | 'favorites' | 'liked';
export const FORMAT_OPTIONS: { id: MediaFormat; label: string }[] = [
  { id: 'all', label: 'Any format' },
  { id: 'movie', label: 'Movies' },
  { id: 'tv', label: 'TV and episodes' },
  { id: 'anime', label: 'Anime' },
  { id: 'youtube', label: 'YouTube' },
];
export const MARKED_OPTIONS: { id: Marked; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'liked', label: 'Liked' },
];

export interface LibraryFilters {
  query: string;
  format: MediaFormat;
  marked: Marked;
}
export interface RankContext {
  isLiked: (t: MediaTitle) => boolean;
  rankOf: Map<string, RankedTitle>;
  pendingTier: Map<string, Tier>;
}

/** No search and both selects at their first option. */
export const filtersIdle = (f: LibraryFilters) =>
  !f.query.trim() && f.format === 'all' && f.marked === 'all';

/** The field's search, the format select and the "Marked" select (the old Favorites / Liked). */
export function matchesFilters(t: MediaTitle, f: LibraryFilters, isLiked: RankContext['isLiked']) {
  if (!matchesQuery(t, f.query) || !matchesFormat(t, f.format)) return false;
  if (f.marked === 'favorites') return !!t.favorite;
  if (f.marked === 'liked') return isLiked(t);
  return true;
}

/**
 * Whether a library title belongs to a poster view. Watched keeps the old filter (marked watched)
 * and also takes every title the ranking holds, so the old "Your ranking" strip loses nothing.
 */
export function inView(t: MediaTitle, view: Exclude<LibraryView, 'disk'>, ctx: RankContext) {
  if (view === 'watchlist') return !!t.watchlist;
  if (view === 'watching') return !!t.watching && !t.watched;
  if (view === 'watched') return !!t.watched || ctx.rankOf.has(t.id) || ctx.pendingTier.has(t.id);
  return true;
}

/** The titles a poster view shows: in the view, past the filters, ranked first then library order. */
export function viewTitles(
  library: MediaTitle[],
  view: Exclude<LibraryView, 'disk'>,
  f: LibraryFilters,
  ctx: RankContext,
): MediaTitle[] {
  return byRank(
    library.filter((t) => inView(t, view, ctx) && matchesFilters(t, f, ctx.isLiked)),
    ctx.rankOf,
  );
}

export interface TitleGroup {
  key: string;
  label: string;
  titles: MediaTitle[];
}
/**
 * Watched, grouped: one group per tier (best first, in rank order), then the titles waiting for a
 * place (sorted into a tier but not placed, or never sorted), then the ones skipped in the ranker.
 * Empty groups are left out. `titles` should already be in rank order.
 */
export function watchedGroups(
  titles: MediaTitle[],
  ctx: Pick<RankContext, 'rankOf'>,
  skipped: readonly string[],
): TitleGroup[] {
  const skip = new Set(skipped);
  const groups: TitleGroup[] = TIERS.map((tier) => ({
    key: tier,
    label: `${tier} · ${TIER_LABEL[tier]}`,
    titles: titles.filter((t) => ctx.rankOf.get(t.id)?.tier === tier),
  }));
  const unplaced = titles.filter((t) => !ctx.rankOf.has(t.id));
  groups.push({
    key: 'waiting',
    label: 'Waiting for a place',
    titles: unplaced.filter((t) => !skip.has(t.id)),
  });
  groups.push({
    key: 'skipped',
    label: 'Skipped in the ranking',
    titles: unplaced.filter((t) => skip.has(t.id)),
  });
  return groups.filter((g) => g.titles.length);
}

/** Year · type for IMDb titles, the channel for YouTube videos. */
export function titleFacts(t: MediaTitle) {
  if (t.source === 'youtube') return t.channel || 'YouTube';
  return [t.year, typeWords(t.type)].filter(Boolean).join(' · ');
}

/** The second line of an item on Watched: "#3 · S · 9/10", the tier waiting, his IMDb score. */
export function watchedLine(t: MediaTitle, ctx: Omit<RankContext, 'isLiked'>) {
  const r = ctx.rankOf.get(t.id);
  if (r) return `#${r.rank} · ${r.tier} · ${r.score}/10`;
  const tier = ctx.pendingTier.get(t.id);
  if (tier) return `${tier} · not placed yet`;
  if (t.yourRating) return `Your ${t.yourRating}/10`;
  return titleFacts(t);
}

// ---------------------------------------------------------------------------------------------
// On disk

/** "1–4", "1, 2", "Specials, 1": runs of three or more seasons collapse to a range. */
export function seasonList(seasons: number[]) {
  const s = [...new Set(seasons)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (s[i] !== 0 && j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    const name = (n: number) => (n === 0 ? 'Specials' : String(n));
    if (j - i >= 2) out.push(`${s[i]}–${s[j]}`);
    else for (let k = i; k <= j; k++) out.push(name(s[k]));
    i = j + 1;
  }
  return out.join(', ');
}

const episodes = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'episode' : 'episodes'}`;

/** What a request keeps: "Seasons 1, 2 · 44 episodes on disk", "Choose seasons to begin", "Film". */
export function requestSummary(r: Acquisition) {
  if (r.kind === 'film') return r.items.length ? 'Film · on disk' : 'Film';
  const real = r.seasons.filter((n) => n !== 0);
  const what = !r.seasons.length
    ? 'Choose seasons to begin'
    : real.length === 1 && r.seasons.length === 1
      ? `Season ${real[0]}`
      : `Seasons ${seasonList(r.seasons)}`;
  return r.items.length ? `${what} · ${episodes(r.items.length)} on disk` : what;
}

/** A Ready poster's second line: the episode count, or "Film". */
export const readyLine = (r: Acquisition) =>
  r.kind === 'film' ? 'Film' : episodes(r.items.length);

/** Download progress as a whole percent, or undefined when the manager gave none. */
export const percent = (r: Acquisition) =>
  r.progress === undefined ? undefined : Math.max(0, Math.min(100, Math.round(r.progress * 100)));

export interface DiskEntry {
  id: string;
  /** The library title when there is one, else a stand-in built from the request. */
  title: MediaTitle;
  request?: Acquisition;
  /** The row's second line. */
  sub: string;
}
export interface DiskGroups {
  attention: DiskEntry[];
  /** Wanted, Searching, Downloading, Importing, Paused: only the states that have rows. */
  states: { state: AcquisitionState; label: string; entries: DiskEntry[] }[];
  ready: DiskEntry[];
  /** Kept titles before the filters. */
  total: number;
  /** Requests marked to keep on disk, before the filters ("Queue selected media" sends these). */
  wantedIds: string[];
}

const ROW_STATES: AcquisitionState[] = [
  'wanted',
  'searching',
  'downloading',
  'importing',
  'paused',
];

/** A title for a request whose show is not in the IMDb library (added through Unwind). */
export function standIn(r: Pick<Acquisition, 'id' | 'title' | 'kind'>): MediaTitle {
  return {
    id: r.id,
    title: r.title,
    url: /^tt\d+$/.test(r.id) ? `https://www.imdb.com/title/${r.id}/` : '',
    type: r.kind === 'film' ? 'Movie' : 'TV Series',
    collections: [],
  };
}

/**
 * Everything MediaDownloads listed (requests that are wanted or have files), plus library titles
 * marked to keep on disk that have no request yet, sorted into the On disk groups and filtered
 * like every other view.
 */
export function onDiskGroups(
  requests: Record<string, Acquisition>,
  library: MediaTitle[],
  titleOf: (id: string) => MediaTitle | undefined,
  f: LibraryFilters,
  isLiked: RankContext['isLiked'],
): DiskGroups {
  const kept = Object.values(requests).filter((r) => r.wanted || r.items.length);
  const orphans = library.filter((t) => t.download && !requests[t.id]);
  const entries: (DiskEntry & { state: AcquisitionState })[] = [
    ...kept.map((r) => {
      const summary = requestSummary(r);
      // A request that needs attention keeps its facts; the problem is said once, under the label.
      const sub =
        r.status === 'attention'
          ? summary
          : r.status === 'ready'
            ? readyLine(r)
            : [summary, r.note].filter(Boolean).join(' · ');
      return { id: r.id, title: titleOf(r.id) || standIn(r), request: r, sub, state: r.status };
    }),
    ...orphans.map((t) => ({
      id: t.id,
      title: t,
      sub: 'Not requested yet',
      state: 'wanted' as const,
    })),
  ];
  const shown = entries.filter((e) => matchesFilters(e.title, f, isLiked));
  const of = (s: AcquisitionState) => shown.filter((e) => e.state === s);
  return {
    attention: of('attention'),
    states: ROW_STATES.map((state) => ({
      state,
      label: ACQUISITION_LABELS[state],
      entries: of(state),
    })).filter((g) => g.entries.length),
    ready: of('ready'),
    total: entries.length,
    wantedIds: kept.filter((r) => r.wanted).map((r) => r.id),
  };
}

const ATTENTION_NOTE =
  'The manager reported a download or import problem. Check its queue before retrying.';

/** The one note under "Needs attention": the requests' own note when they share one. */
export function attentionNote(entries: Pick<DiskEntry, 'request'>[]) {
  const notes = [...new Set(entries.map((e) => e.request?.note).filter(Boolean))];
  return notes.length === 1 ? notes[0]! : ATTENTION_NOTE;
}

/**
 * What the storage guard's note is: a real storage problem (the drive is missing, or the space
 * or budget is used up) for the amber block, or a progress word for the Downloading group's
 * quiet line ("Fetching file information before starting the download.").
 */
export function storageNotice(s: Pick<AcquisitionView['storage'], 'available' | 'note'>): {
  problem?: string;
  progress?: string;
} {
  if (!s.note) return {};
  if (!s.available || /storage limit|free space|drive|disk is full/i.test(s.note))
    return { problem: s.note };
  return { progress: s.note };
}

// ---------------------------------------------------------------------------------------------
// The line under the header and the service block

const GIB = 1024 ** 3;
export const gib = (bytes: number) => Math.round(bytes / GIB).toLocaleString('en-US');

/**
 * "747 titles · 12 liked · 13 kept on disk · 580 of 1,000 GiB used" (the parts that are known;
 * liked as the old page counted it, see derive.likedBy).
 */
export function libraryLine(
  titles: number,
  downloads?: Pick<AcquisitionView, 'requests' | 'storage'>,
  liked?: number,
) {
  const parts = [`${titles.toLocaleString('en-US')} ${titles === 1 ? 'title' : 'titles'}`];
  if (liked !== undefined) parts.push(`${liked.toLocaleString('en-US')} liked`);
  if (downloads) {
    const kept = Object.values(downloads.requests).filter((r) => r.wanted).length;
    parts.push(`${kept.toLocaleString('en-US')} kept on disk`);
    const s = downloads.storage;
    if (s.budgetBytes > 0) parts.push(`${gib(s.usedBytes)} of ${gib(s.budgetBytes)} GiB used`);
  }
  return parts.join(' · ');
}

/** The storage track's hover text: free space, the reserve, the network, the download rules. */
export function storageDetail(d: Pick<AcquisitionView, 'storage' | 'networkMode'>) {
  return [
    `${gib(d.storage.freeBytes)} GiB free`,
    `${gib(d.storage.reservedBytes)} GiB reserved for downloads`,
    d.networkMode === 'direct' ? 'Direct internet, VPN off' : 'Proton VPN',
    'Original audio, English subtitles',
  ].join(' · ');
}

const SERVICE_NAME: Record<string, string> = {
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  sources: 'Prowlarr',
  jellyfin: 'Jellyfin',
  network: 'The network',
  worker: 'The download worker',
  guard: 'The storage guard',
  setup: 'Setup',
};
const SERVICE_EFFECT: Record<string, string> = {
  sonarr: 'Shows cannot be searched or imported until it is back. Films are not affected.',
  radarr: 'Films cannot be searched or imported until it is back. Shows are not affected.',
  jellyfin: 'Files on disk cannot be played until it is back.',
};
// Managers that answer or not; the others (network, worker, guard, sources) carry a setup note.
const ANSWERS = new Set(['sonarr', 'radarr', 'jellyfin']);
export const serviceName = (key: string) =>
  SERVICE_NAME[key] || key.charAt(0).toUpperCase() + key.slice(1);
const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * The amber block for services that are not ready: null when every service is fine. One manager
 * says what stops working; another service gives its own note; several are named together.
 */
export function serviceTrouble(
  services: Record<string, { ok: boolean; note?: string }>,
): { label: string; say: string } | null {
  const bad = Object.entries(services).filter(([, s]) => !s.ok);
  if (!bad.length) return null;
  const names = bad.map(([k]) => serviceName(k));
  if (bad.length === 1) {
    const [key, s] = bad[0];
    const answers = ANSWERS.has(key);
    return {
      label: `${names[0]} is not ${answers ? 'answering' : 'ready'}`,
      say: (answers && SERVICE_EFFECT[key]) || s.note || SERVICE_EFFECT[key] || '',
    };
  }
  return {
    label: `${joinNames(names)} are not ready`,
    say: 'Downloads and imports wait until they are back.',
  };
}
