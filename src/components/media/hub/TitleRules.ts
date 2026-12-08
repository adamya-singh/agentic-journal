// Which actions the title panel shows for one title, and what they say. Pure, so the rules
// (taken from the old /media card, KeepOnDisk and the old Unwind page) can be tested.
import type { ShowCard } from '@/lib/media/unwind-view';
import { isImdb } from '@/lib/media/ranking';
import { typeWords } from './posters';
import type { Acquisition, MediaTitle, MediaView, RankedTitle, Tier } from './types';

/** Where the hub found the title: his library, the IMDb picks, the hidden picks, or nowhere. */
export type TitleWhere = 'library' | 'pick' | 'dismissed' | 'none';

export interface TitleFacts {
  id: string;
  title?: MediaTitle;
  where: TitleWhere;
  /** Its Unwind card, when it is a show or film in Unwind. */
  show?: ShowCard;
  /** Its download request, when it has one. */
  request?: Acquisition;
  rank?: RankedTitle;
  /** Sorted into a tier but not yet placed. */
  pendingTier?: Tier;
  /** An IMDb request for this title is queued or running. */
  saving: boolean;
  /** Marked "Interested" (the old card's toggle). */
  interested: boolean;
}

export interface TitleActions {
  name: string;
  /** The one primary action: Play (a link) or Keep on disk. */
  play?: { href: string; label: 'Play' | 'Resume'; line: string };
  keep: boolean;
  /** The watch page link for an Unwind title that does not play here yet. */
  findWay?: string;
  /** Show the "On disk" block. */
  onDisk: boolean;
  kept: boolean;
  /** Seasons can be chosen (a series that is kept). */
  seasons: boolean;
  retry: boolean;
  // "Yours" rows. A row is undefined when it does not show.
  watched?: { value: string; seen: boolean };
  watchlist?: { value: string; add: boolean };
  watching?: { on: boolean };
  favorite?: { on: boolean };
  rank?: { value: string; button?: 'Rank' | 'Move'; tiers: boolean };
  // Unwind
  markWatched?: { key: string; label: string };
  pause: boolean;
  unpause: boolean;
  notForMe: boolean;
  // Picks
  interest: boolean;
  notInterested: boolean;
  restore: boolean;
  /** A kept YouTube video can be removed from the library. */
  remove: boolean;
  link?: { href: string; label: string };
  facts: string;
  badges: string[];
}

/** IMDb types the download manager can request (the server's knownTitle rule). */
const DOWNLOADABLE =
  /^(Movie|TV Movie|TV Series|TV Mini Series|TV Mini-Series|TVSeries|TVMiniSeries)$/i;

export const watchHref = (id: string, key?: string) =>
  `/media/unwind/watch?id=${encodeURIComponent(id)}${key ? `&ep=${encodeURIComponent(key)}` : ''}`;

/** 754 s as "12:34", 3,700 s as "1:01:40". */
export function clockLabel(sec: number) {
  const h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60),
    s = Math.floor(sec % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** "S3E1" as "Season 3 · Episode 1"; anything else (a film) as nothing. */
export function episodeWords(key: string) {
  const m = key.match(/^S(\d+)E(\d+)$/);
  return m ? `Season ${Number(m[1])} · Episode ${Number(m[2])}` : '';
}

/** Where the hub has the title, library first (the hub's titleOf prefers it too). */
export function titleWhere(data: MediaView | undefined, id: string): TitleWhere {
  if (!data) return 'none';
  if (data.library.some((t) => t.id === id)) return 'library';
  if (data.picks.some((t) => t.id === id)) return 'pick';
  if (data.dismissed.some((t) => t.id === id)) return 'dismissed';
  return 'none';
}

function facts(t: MediaTitle | undefined, show: ShowCard | undefined) {
  const episodes = show?.kind === 'series' && show.total ? `${show.total} episodes` : null;
  const parts = t
    ? t.source === 'youtube'
      ? [t.channel, 'YouTube']
      : [t.year, typeWords(t.type), t.imdbRating ? `IMDb ${t.imdbRating}` : null, episodes]
    : show
      ? [
          show.year?.slice(0, 4),
          show.kind === 'film' ? 'Film' : 'TV series',
          show.network,
          episodes,
        ]
      : [];
  return parts.filter(Boolean).join(' · ');
}

function playOf(f: TitleFacts): TitleActions['play'] {
  const next = f.show?.next;
  const items = f.request?.items || [];
  let key: string | undefined;
  if (next?.playable) key = next.key;
  else if (items.length) key = items.some((i) => i.key === next?.key) ? next!.key : items[0].key;
  if (!key) return undefined;
  const resume = next?.key === key && next.resumeAt > 0 ? next.resumeAt : 0;
  const series = (f.request?.kind || f.show?.kind) === 'series';
  const line = [
    episodeWords(key),
    resume ? `Resume at ${clockLabel(resume)}` : null,
    items.length
      ? series
        ? `${items.length.toLocaleString()} ${items.length === 1 ? 'episode' : 'episodes'} on disk`
        : 'On disk'
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const id = f.show?.id || f.request?.id || f.id;
  return { href: watchHref(id, key), label: resume ? 'Resume' : 'Play', line };
}

/** Every action the panel shows for one title, with the old rules for when each shows. */
export function titleActions(f: TitleFacts): TitleActions {
  const { id, title: t, where, show, request, rank, pendingTier, saving } = f;
  const imdb = isImdb(id);
  const youtube = t?.source === 'youtube' || id.startsWith('yt:');
  const kept = !!t?.download || !!request?.wanted;
  const play = playOf(f);
  const canKeep =
    imdb &&
    !youtube &&
    where !== 'dismissed' &&
    (!!show || !!request || DOWNLOADABLE.test(t?.type || ''));
  const series =
    (request?.kind || show?.kind || (/series/i.test(t?.type || '') ? 'series' : 'film')) ===
    'series';
  const next = show?.next;
  // The old card: IMDb writes only for IMDb titles, and nothing while a write is saving.
  const known = !!t && where !== 'none';
  const watched =
    imdb && known && where !== 'dismissed'
      ? { value: t!.watched ? 'Yes' : 'No', seen: !t!.watched && !saving }
      : undefined;
  const watchlist =
    imdb && known && where !== 'dismissed'
      ? { value: t!.watchlist ? 'On' : 'Off', add: !t!.watchlist && !saving }
      : undefined;
  const rankValue = rank
    ? `#${rank.rank} · ${rank.tier} · ${rank.score}/10`
    : pendingTier
      ? `${pendingTier} · not placed yet`
      : show?.ranked
        ? 'In your ranking'
        : 'Not ranked';
  const finishedShow = show?.state === 'finished';
  const rankRow =
    rank || t?.watched
      ? { value: rankValue, button: rank ? ('Move' as const) : ('Rank' as const), tiers: false }
      : finishedShow
        ? show!.ranked
          ? { value: rankValue, button: 'Move' as const, tiers: false }
          : { value: rankValue, tiers: true }
        : undefined;
  const badges = [
    rank
      ? `#${rank.rank} · ${rank.tier} · ${rank.score}/10`
      : pendingTier
        ? `${pendingTier} · not placed yet`
        : t?.yourRating
          ? `Your ${t.yourRating}/10`
          : null,
    t?.watched ? 'Watched' : t?.watching ? 'Watching' : null,
    t?.watchlist ? 'On your IMDb Watchlist' : null,
    f.interested && where === 'pick' ? 'Interested' : null,
    saving ? 'Saving to IMDb…' : null,
  ].filter((b): b is string => !!b);
  return {
    name: t?.title || show?.title || request?.title || 'Title',
    play,
    keep: !play && canKeep && !kept,
    findWay: !play && next && !next.playable && show ? watchHref(show.id, next.key) : undefined,
    onDisk: kept || !!request,
    kept,
    seasons: kept && series,
    retry: !!request?.wanted,
    watched,
    watchlist,
    watching: where === 'library' && !t?.watched ? { on: !!t?.watching } : undefined,
    favorite: where === 'library' ? { on: !!t?.favorite } : undefined,
    rank: rankRow,
    markWatched: next ? { key: next.key, label: next.label } : undefined,
    pause: show?.state === 'watching',
    unpause: show?.state === 'paused',
    notForMe: show?.state === 'deck',
    interest: where === 'pick',
    notInterested: where === 'pick',
    restore: where === 'dismissed',
    remove: youtube && where === 'library',
    link: t?.url
      ? { href: t.url, label: youtube ? 'Open on YouTube' : 'Open on IMDb' }
      : imdb
        ? { href: `https://www.imdb.com/title/${id}/`, label: 'Open on IMDb' }
        : undefined,
    facts: facts(t, show),
    badges,
  };
}
