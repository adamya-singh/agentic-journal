import type { BookmarkMediaIndex, BookmarkSource, BookmarkState, BookmarkTranscripts } from '@/lib/bookmarks/types';
import type { DailyVideosFile } from '@/lib/bookmarks/daily-videos';
import { compassDir, readShortTermCompass } from '@/lib/compass/read';
import { todayInNewYork } from '@/lib/compass/dates';
import { summarize } from '@/lib/media/feed-store';
import type { FeedState } from '@/lib/media/feed-types';
import { jobOff } from '../kit/jobs';
import { LABELS_PATH, parseLabels } from '../kit/labels';
import { rateReading } from '../kit/rate';
import type { LiveCheck, LiveContext } from '../kit/types';
import { after, DAY_MS, day, HOUR_MS, latest, names, noon, num, oldest, plural } from '../kit/words';

/** The feed curator runs daily at 7:00 (src/lib/media/feed-cron.ts); a day and two hours allows for a slow pass. */
const FEED_WITHIN_MS = 26 * HOUR_MS;
/**
 * A download in the manager's queue that has not finished in 3 days is stuck. The acquisition worker reconciles every
 * 30 seconds and searches again every 6 hours when a search found nothing (src/lib/media/acquisition-worker.ts), so a
 * season normally lands within a day.
 */
const STUCK_MS = 3 * DAY_MS;
/** IMDb syncs only when he presses Refresh IMDb (docs/media.md): nothing in the app schedules it. */
const IMDB_WITHIN_MS = 7 * DAY_MS;
/** The X refresh is due 3 days after the last one and runs at the next Action Cards pass (7:30 or 17:30). */
const BOOKMARKS_WITHIN_MS = 4 * DAY_MS;
/**
 * The acquisition worker asks Jellyfin what the PS4 plays by default every 10 minutes (src/lib/media/subtitle-text.ts);
 * a reading older than two hours says the worker is not running.
 */
const SUBTITLES_READ_WITHIN_MS = 2 * HOUR_MS;
/**
 * A new download is read into text within its first passes (about a minute per episode, ten for a film, one file at
 * a time); one that still plays pictures six hours after it landed on disk was not.
 */
const SUBTITLES_GRACE_MS = 6 * HOUR_MS;

/**
 * media/subtitles.json (src/lib/media/subtitle-text.ts): what Jellyfin plays by default for the PS4 user, as the
 * acquisition worker last read it. `picture` is every file whose default subtitle is a picture, with when it landed.
 */
interface SubtitlesFile {
  jellyfin?: { at: string; files: number; picture: { rel: string; title: string; mtime?: string }[] };
}

/** The feed is judged against a new compass by the curator's daily passes; three days allows a slow start. */
const NEW_PERIOD_WITHIN_MS = 3 * DAY_MS;
/** A show's episode list is read again from the catalog once it is a week old (src/lib/media/unwind-store.ts); a day more allows a slow refresh. */
const EPISODES_WITHIN_MS = 8 * DAY_MS;
/** media/unwind.json: the shows on Unwind, with when each one's episode list was last read from the catalog. */
interface UnwindShows { shows: Record<string, { title: string; kind: string; state: string; episodesAt?: string }> }

/** media/youtube.json (src/lib/media/youtube-store.ts): when the last sync finished. */
interface YouTubeFile { lastSyncAt?: string }
/** media/state.json (src/lib/media/store.ts): the media worker's jobs, oldest first, and the last IMDb library sync. */
interface MediaState {
  syncedAt?: string;
  jobs?: { action: string; status: string; titleId?: string; createdAt: string; finishedAt?: string; error?: string }[];
}
/** media/feed.json (src/lib/media/feed-store.ts): the feed's items and the curator's passes, oldest first. */
interface FeedFile { items: Record<string, { state: string; votedAt?: string }>; curator: { runs: { at: string; added: number }[] } }
/** media/acquisition.json (src/lib/media/acquisition-store.ts): what he marked for download and what is on disk. */
interface Acquisition {
  title: string;
  kind: 'film' | 'series';
  seasons: number[];
  wanted: boolean;
  status: string;
  note?: string;
  items: { key: string }[];
  searchedAt?: string;
}
interface AcquisitionFile { requests: Record<string, Acquisition> }
/** media/unwind.json (src/lib/media/unwind-store.ts): each show's episodes, as the acquisition worker copies them. */
interface UnwindFile { shows: Record<string, { episodes?: { key: string; season: number; airdate?: string }[] }> }
/** media/tbpn.json (src/lib/media/tbpn.ts): the Diet TBPN playlist, refreshed when the page is open. */
interface TbpnFile { syncedAt?: string; attemptedAt?: string; error?: string; episodes: Record<string, { publishedAt?: string }> }

/**
 * What a title still lacks: the aired episodes of its wanted seasons with no file, ['film'] for a film without its
 * file, ['all'] for a series with no file whose episodes the worker has not listed yet.
 */
function missing(r: Acquisition, episodes: { key: string; season: number; airdate?: string }[], now: Date): string[] {
  if (r.kind === 'film') return r.items.length ? [] : ['film'];
  const have = new Set(r.items.map((item) => item.key));
  const aired = episodes.filter((ep) => r.seasons.includes(ep.season) && ep.airdate && Date.parse(ep.airdate) <= now.getTime());
  if (!aired.length) return r.items.length ? [] : ['all'];
  return aired.filter((ep) => !have.has(ep.key)).map((ep) => ep.key);
}

/** Every title marked for download, with what it still lacks. */
function wanted(ctx: LiveContext) {
  const requests = ctx.json<AcquisitionFile>('media/acquisition.json')?.requests ?? {};
  const shows = ctx.json<UnwindFile>('media/unwind.json')?.shows ?? {};
  return Object.entries(requests)
    .filter(([, r]) => r.wanted)
    .map(([id, r]) => ({ ...r, missing: missing(r, shows[id]?.episodes ?? [], ctx.now) }));
}

export const checks: LiveCheck[] = [
  {
    // The media worker syncs once a day and retries every hour after a failure (src/lib/media/worker.ts).
    result: 'media.youtube-sync',
    check(ctx) {
      const last = ctx.json<YouTubeFile>('media/youtube.json')?.lastSyncAt;
      if (last && ctx.now.getTime() - Date.parse(last) < DAY_MS) {
        return { state: 'arriving', detail: `Synced ${day(last)}.`, lastArrivedAt: last };
      }
      const since = last && after(last, DAY_MS);
      const none = last ? `No sync since ${day(last)}.` : 'YouTube history has never synced.';
      const sync = ctx.json<MediaState>('media/state.json')?.jobs?.filter((job) => job.action === 'youtube-sync').pop();
      if (sync?.status === 'failed' && /sign in/i.test(sync.error ?? '')) {
        return { state: 'waiting-on-you', detail: `${none} Sign in to YouTube in OpenClaw's browser.`, since, lastArrivedAt: last };
      }
      const why = sync?.status === 'failed' ? ` ${sync.error ?? 'The last sync failed.'}` : '';
      return { state: 'not-arriving', detail: `${none}${why}`, since, lastArrivedAt: last };
    },
  },
  {
    result: 'media.feed-pass',
    check(ctx) {
      const feed = ctx.json<FeedFile>('media/feed.json');
      const last = feed?.curator.runs.at(-1)?.at;
      const fresh = Object.values(feed?.items ?? {}).filter((item) => item.state === 'new').length;
      if (last && ctx.now.getTime() - Date.parse(last) < FEED_WITHIN_MS) {
        if (fresh) return { state: 'arriving', detail: `Curated ${day(last)}; ${plural(fresh, 'new item')} to show.`, lastArrivedAt: last };
        return { state: 'not-arriving', detail: `Curated ${day(last)}, but the feed has nothing new to show.`, lastArrivedAt: last };
      }
      const job = ctx.cron('Agentic Journal Feed Curator');
      if (!job?.enabled) return { ...jobOff(job, 'The Feed Curator job'), lastArrivedAt: last };
      const none = last ? `No curator pass since ${day(last)}.` : 'The feed has never had a curator pass.';
      return { state: 'not-arriving', detail: `${none} ${job.lastError ?? ''}`, since: last && after(last, FEED_WITHIN_MS), lastArrivedAt: last };
    },
  },
  {
    // His votes, and his Good / Bad marks keyed by the feed item's id; a mark on an item he also voted on wins.
    result: 'media.feed-fit',
    check(ctx) {
      const marks = parseLabels(ctx.text(LABELS_PATH)).filter((label) => label.result === 'media.feed-fit');
      const marked = new Set(marks.map((label) => label.id));
      const votes = Object.entries(ctx.json<FeedFile>('media/feed.json')?.items ?? {}).flatMap(([id, item]) =>
        (item.state === 'up' || item.state === 'down') && item.votedAt && !marked.has(`media.feed-fit:${id}`)
          ? [{ good: item.state === 'up', at: item.votedAt }]
          : [],
      );
      return rateReading([...votes, ...marks.map((label) => ({ good: label.label === 'good', at: label.at }))], {
        last: 30,
        floor: 0.7,
        min: 10,
        words: (good, of) => `You liked ${num(good)} of the last ${num(of)} feed items you voted on or marked`,
      });
    },
  },
  {
    // "Flagged" is Needs attention; "stuck" is any other state short of Ready. Either is wrong once every file is there.
    result: 'media.download-clean',
    check(ctx) {
      const all = wanted(ctx);
      const wrong = all.filter((r) => r.status !== 'ready' && r.missing.length === 0).map((r) => r.title);
      if (wrong.length) {
        return { state: 'not-arriving', detail: `${names(wrong)} ${wrong.length === 1 ? 'is' : 'are'} flagged or stuck with every file on disk.` };
      }
      return { state: 'arriving', detail: `No download is flagged while its files are present (${plural(all.length, 'title')}).` };
    },
  },
  {
    // searchedAt is when the worker sent the search for what he asked; it stays put once a file or a queue entry exists.
    result: 'media.download',
    check(ctx) {
      const short = wanted(ctx).filter((r) => r.missing.length);
      const choose = short.filter((r) => /choose seasons/i.test(r.note ?? '')).map((r) => r.title);
      if (choose.length) return { state: 'waiting-on-you', detail: `Choose seasons to download for ${names(choose)}.` };
      const stuck = short.filter((r) => r.searchedAt && ctx.now.getTime() - Date.parse(r.searchedAt) > STUCK_MS);
      if (stuck.length) {
        const first = oldest(stuck.map((r) => r.searchedAt!));
        const what = stuck.map((r) => (r.kind === 'film' || r.missing[0] === 'all' ? r.title : `${r.title} (${plural(r.missing.length, 'episode')})`));
        return { state: 'not-arriving', detail: `Searched ${day(first)}, still not on disk: ${names(what)}.`, since: after(first, STUCK_MS) };
      }
      if (short.length) return { state: 'arriving', detail: `${names(short.map((r) => r.title))} on the way; none older than 3 days.` };
      return { state: 'arriving', detail: 'Everything marked for download is on disk.' };
    },
  },
  {
    // Jellyfin's own answer, not the worker's record of what it wrote: the default subtitle stream of each file it
    // lists for the PS4 user (MediaSources[].DefaultSubtitleStreamIndex), kept by the worker only when it is a picture.
    result: 'media.subtitles-text',
    check(ctx) {
      const read = ctx.json<SubtitlesFile>('media/subtitles.json')?.jellyfin;
      if (!read) return null;
      if (ctx.now.getTime() - Date.parse(read.at) > SUBTITLES_READ_WITHIN_MS) {
        return { state: 'unknown', detail: `What the PS4 plays by default was last read ${day(read.at)}; is the acquisition worker running?` };
      }
      const landed = (p: { mtime?: string }) => (p.mtime ? Date.parse(p.mtime) : 0);
      const late = read.picture.filter((p) => ctx.now.getTime() - landed(p) > SUBTITLES_GRACE_MS);
      const fresh = read.picture.length - late.length;
      if (late.length) {
        const byTitle = new Map<string, number>();
        for (const p of late) byTitle.set(p.title, (byTitle.get(p.title) ?? 0) + 1);
        const titles = [...byTitle].map(([title, n]) => (n > 1 ? `${title} (${n})` : title));
        const since = oldest(late.map((p) => p.mtime ?? read.at));
        return {
          state: 'not-arriving',
          detail: `${plural(late.length, 'file')} ${late.length === 1 ? 'plays' : 'play'} picture subtitles on the PS4: ${names(titles)}.`,
          since: after(since, SUBTITLES_GRACE_MS),
        };
      }
      const reading = fresh ? `; ${plural(fresh, 'new download')} being read` : '';
      return { state: 'arriving', detail: `None of ${plural(read.files, 'file')} plays picture subtitles on the PS4${reading}.`, lastArrivedAt: read.at };
    },
  },
  {
    result: 'media.imdb-in',
    check(ctx) {
      const media = ctx.json<MediaState>('media/state.json');
      const last = media?.syncedAt;
      if (last && ctx.now.getTime() - Date.parse(last) < IMDB_WITHIN_MS) {
        return { state: 'arriving', detail: `IMDb library synced ${day(last)}.`, lastArrivedAt: last };
      }
      const none = last ? `No IMDb sync since ${day(last)}.` : 'The IMDb library has never synced.';
      const sync = media?.jobs?.filter((job) => job.action === 'sync').pop();
      const why = sync?.status === 'failed' ? ` ${sync.error ?? ''}` : ' Press Refresh IMDb on Media.';
      return { state: 'waiting-on-you', detail: `${none}${why}`, since: last && after(last, IMDB_WITHIN_MS), lastArrivedAt: last };
    },
  },
  {
    // A failed IMDb write waits for an explicit retry (docs/media.md); a later success of the same change clears it.
    result: 'media.imdb-out',
    check(ctx) {
      const jobs = (ctx.json<MediaState>('media/state.json')?.jobs ?? []).filter((job) => ['rating', 'seen', 'watchlist'].includes(job.action));
      const left = jobs.filter(
        (job, i) => job.status === 'failed' && !jobs.slice(i + 1).some((later) => later.action === job.action && later.titleId === job.titleId && later.status === 'succeeded'),
      );
      const lastOk = jobs.filter((job) => job.status === 'succeeded').pop()?.finishedAt;
      if (!left.length) return { state: 'arriving', detail: 'No IMDb change failed and was left.', lastArrivedAt: lastOk };
      const since = left[0].finishedAt ?? left[0].createdAt;
      const what = `${plural(left.length, 'IMDb change')} failed since ${day(since)} and ${left.length === 1 ? 'waits' : 'wait'} for a retry.`;
      // Every message the worker gives a write that could not reach IMDb asks him to check the sign-in or a CAPTCHA.
      if (left.every((job) => /login|sign in|captcha|account/i.test(job.error ?? ''))) {
        return { state: 'waiting-on-you', detail: `${what} Check IMDb in OpenClaw's browser.`, since, lastArrivedAt: lastOk };
      }
      return { state: 'not-arriving', detail: what, since, lastArrivedAt: lastOk };
    },
  },
  {
    // The page refreshes the playlist when it is opened and the list is over 30 minutes old (src/lib/media/tbpn.ts).
    result: 'media.tbpn',
    check(ctx) {
      const tbpn = ctx.json<TbpnFile>('media/tbpn.json');
      const last = tbpn?.syncedAt;
      if (tbpn?.error && tbpn.attemptedAt !== last) {
        return { state: 'not-arriving', detail: `Last refresh failed ${day(tbpn.attemptedAt!)}: ${tbpn.error}`, since: tbpn.attemptedAt, lastArrivedAt: last };
      }
      if (!last) return { state: 'not-arriving', detail: 'The TBPN playlist has never synced.' };
      const from = Date.parse(last) - 60 * DAY_MS;
      const recent = Object.values(tbpn.episodes).filter((ep) => ep.publishedAt && Date.parse(ep.publishedAt) >= from).length;
      if (!recent) return { state: 'not-arriving', detail: `Synced ${day(last)}, but no episode is from the last 60 days.`, lastArrivedAt: last };
      return { state: 'arriving', detail: `Synced ${day(last)} with ${plural(recent, 'episode')} from the last 60 days.`, lastArrivedAt: last };
    },
  },
  {
    // The Action Cards job refreshes from X when 3 days have passed (src/lib/action-cards/digest.ts) and never retries.
    result: 'media.bookmarks-sync',
    check(ctx) {
      const state = ctx.json<BookmarkState>('bookmarks/state.json');
      const last = state?.lastSyncAt;
      if (last && ctx.now.getTime() - Date.parse(last) < BOOKMARKS_WITHIN_MS) {
        return { state: 'arriving', detail: `Synced ${day(last)}.`, lastArrivedAt: last };
      }
      const none = last ? `No sync since ${day(last)}.` : 'X bookmarks have never synced.';
      const since = last && after(last, BOOKMARKS_WITHIN_MS);
      const job = state?.job;
      // A paused sync blocks every new one until he resumes or cancels it (src/lib/bookmarks/sync.ts).
      if (job?.status === 'paused') {
        const why = (job.reason ?? '').split('. ')[0].replace(/\.$/, '');
        return { state: 'waiting-on-you', detail: `${none} Paused ${day(job.updatedAt)} (${why}): resume or cancel it.`, since: job.updatedAt, lastArrivedAt: last };
      }
      if ((job?.status === 'running' || job?.status === 'queued') && ctx.now.getTime() - Date.parse(job.updatedAt) > HOUR_MS) {
        return { state: 'not-arriving', detail: `${none} A sync has hung since ${day(job.updatedAt)}.`, since: job.updatedAt, lastArrivedAt: last };
      }
      const cron = ctx.cron('Agentic Journal Action Cards');
      if (!cron?.enabled) {
        const off = jobOff(cron, 'The Action Cards job');
        return { ...off, detail: `${none} ${off.detail}`, lastArrivedAt: last };
      }
      return { state: 'not-arriving', detail: none, since, lastArrivedAt: last };
    },
  },
  {
    // Files and transcripts come from the bookmark worker's daily pass (src/lib/bookmarks/daily-videos.ts, a daily cap)
    // or npm run bookmarks:videos and bookmarks:transcripts.
    result: 'media.bookmarks-video',
    check(ctx) {
      const sources = ctx.json<Record<string, BookmarkSource>>('bookmarks/sources.json') ?? {};
      const files = ctx.json<BookmarkMediaIndex>('bookmarks/media.json') ?? {};
      const transcripts = ctx.json<BookmarkTranscripts>('bookmarks/transcripts.json') ?? {};
      // What the job marked as never to be had (the post is gone or has no video, the file is gone) is not lacking.
      const failures = ctx.json<DailyVideosFile>('bookmarks/daily-videos.json')?.failures ?? {};
      const all = Object.values(sources).flatMap((post) => post.media.flatMap((m, i) => (m.type === 'photo' ? [] : [`${post.id}:${i}`])));
      const done = (key: string) => !!files[key] && key in transcripts;
      const lost = all.filter((key) => !done(key) && failures[key]?.final).length;
      const videos = all.length - lost;
      const lacking = all.filter((key) => !done(key) && !failures[key]?.final).length;
      const lastSaved = latest(Object.values(files).map((file) => file.savedAt));
      const notHad = lost ? ` ${num(lost)} could not be had.` : '';
      if (!lacking) return { state: 'arriving', detail: `All ${plural(videos, 'bookmarked video')} that can be had have a file and a transcript.${notHad}`, lastArrivedAt: lastSaved };
      const saved = lastSaved ? ` None saved since ${day(lastSaved)}.` : '';
      return {
        state: 'not-arriving',
        detail: `${num(lacking)} of ${plural(videos, 'bookmarked video')} are still to be saved (a file or a transcript).${notHad}${saved}`,
        lastArrivedAt: lastSaved,
      };
    },
  },
  {
    // A new period opens on the compass; the curator's pass judges the feed's items against it (feed-judge --compass
    // short) and records the period it judged for (feed.json shortJudged); it is done once as many items carry a
    // short-term judgment as a long-term one, up to 400 (the curator's own test, src/lib/media/feed-cli.ts).
    result: 'media.feed-new-period',
    check(ctx) {
      const job = ctx.cron('Agentic Journal Feed Curator');
      if (!job?.enabled) return jobOff(job, 'The feed curator');
      const compass = readShortTermCompass(compassDir(), todayInNewYork(ctx.now));
      const period = compass.period;
      if (!period) return { state: 'unknown', detail: 'No short-term compass period is open.' };
      const feed = ctx.json<FeedState>('media/feed.json');
      if (!feed) return { state: 'unknown', detail: 'The feed could not be read.' };
      const { judged } = summarize(feed, 'long', ctx.now.getTime());
      const done = feed.shortJudged?.period === period.id && judged.short >= Math.min(judged.long, 400);
      const opened = noon(compass.opened ?? period.start);
      if (done) return { state: 'arriving', detail: `The feed is judged against the compass that opened ${day(opened)}.`, lastArrivedAt: feed.shortJudged!.at };
      if (ctx.now.getTime() - Date.parse(opened) <= NEW_PERIOD_WITHIN_MS) {
        return { state: 'arriving', detail: `The compass opened ${day(opened)}; the feed is being judged against it.` };
      }
      return {
        state: 'not-arriving',
        detail: feed.shortJudged?.period === period.id
          ? `The compass opened ${day(opened)}; only ${num(judged.short)} of ${num(Math.min(judged.long, 400))} feed items are judged against it.`
          : `The compass opened ${day(opened)} and the feed has not been judged against it.`,
        since: after(opened, NEW_PERIOD_WITHIN_MS),
      };
    },
  },
  {
    // Each show he is watching has its episode list read again from the catalog once it is a week old, so a new
    // season is on Unwind within a week of being listed.
    result: 'media.new-seasons',
    check(ctx) {
      const shows = Object.values(ctx.json<UnwindShows>('media/unwind.json')?.shows ?? {}).filter((s) => s.kind === 'series' && s.state === 'watching');
      if (!shows.length) return { state: 'arriving', detail: 'You are watching no show on Unwind.' };
      const stale = shows.filter((s) => !s.episodesAt || ctx.now.getTime() - Date.parse(s.episodesAt) > EPISODES_WITHIN_MS);
      const last = latest(shows.flatMap((s) => (s.episodesAt ? [s.episodesAt] : [])));
      if (stale.length) {
        const read = stale.flatMap((s) => (s.episodesAt ? [s.episodesAt] : []));
        const first = read.length ? oldest(read) : undefined;
        return {
          state: 'not-arriving',
          detail: `${names(stale.map((s) => s.title))}: episodes not checked for new seasons${first ? ` since ${day(first)}` : ''}.`,
          since: first && after(first, EPISODES_WITHIN_MS),
          lastArrivedAt: last,
        };
      }
      return { state: 'arriving', detail: `The ${plural(shows.length, 'show')} you are watching were checked for new episodes, the last ${day(last!)}.`, lastArrivedAt: last };
    },
  },
];
