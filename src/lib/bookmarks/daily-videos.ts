// Once a day the bookmark worker (scripts/bookmarks-worker.ts) saves the videos of bookmarked posts that lack them,
// and their transcripts, newest bookmark first, within a daily cap (Adamya, Dec 9 2026: "Save all, on a schedule").
// What it costs: an X lookup of a post imported before video links were asked for is $0.005, drawn from the local
// monthly allowance his own syncs use (sync.ts); the job never takes the month past JOB_SHARE of it, so his syncs keep
// the rest. The MP4 downloads are free (~20 MB each); Google speech-to-text is ~$0.016 an audio minute.
// So a day spends at most DAILY.lookups × $0.005 ($0.15) + DAILY.minutes × $0.016 ($0.96), and the backlog clears
// over days. A video that failed for a reason that will not change (X has no video for it: deleted, protected, none;
// its file is gone or too large; it is longer than a day's minutes) is never tried again; any other failure is tried
// again on later days, MAX_TRIES in all. BOOKMARK_VIDEOS_DISABLED=1 turns it off.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { BookmarkMediaIndex, BookmarkSource, BookmarkTranscripts } from './types.ts';
import { readJson, readMediaIndex, readSources, readState, readTranscripts, withLock, writeJson } from './store.ts';
import { downloadVideos, localMediaFile, mediaDir } from './media.ts';
import { billingMonth, LOOKUP_COST, MONTHLY_LIMIT, refreshVideoLinks } from './sync.ts';

export const DAILY = {
  lookups: 30, // posts looked up on X for their video links: $0.15
  videos: 60, // videos downloaded: ~1.2 GB
  minutes: 60, // audio minutes transcribed: ~$0.96 at most
};
/** The share of the monthly X allowance the job may use; his own syncs keep the rest. */
export const JOB_SHARE = 0.5;
export const MAX_TRIES = 3;
export const RUN_EVERY_MS = 24 * 60 * 60_000;
/** Downloads wait while the data disk has less free than this. */
export const MIN_FREE_BYTES = 5 * 1024 ** 3;
const FILE = 'daily-videos.json';

export const bookmarkVideosDisabled = () => process.env.BOOKMARK_VIDEOS_DISABLED === '1';

export interface VideoFailure {
  step: 'link' | 'file' | 'transcript';
  reason: string;
  tries: number;
  final: boolean;
  at: string;
}
export interface DailyVideosFile {
  lastRunAt?: string;
  lastRun?: { lookups: number; saved: number; transcribed: number; notes: string[] };
  /** By media key (postId:index). */
  failures: Record<string, VideoFailure>;
}
export const readDailyVideos = () => readJson<DailyVideosFile>(FILE, { failures: {} });

/** One bookmarked video: its media key, post, place in the post, whether X gave its link, and its length. */
interface Video {
  key: string;
  postId: string;
  link: boolean;
  seconds?: number;
}

/** Every video of the account's bookmarks, newest bookmark first. */
function videos(sources: Record<string, BookmarkSource>, accountId: string | undefined): Video[] {
  return Object.values(sources)
    .filter((s) => s.accountId === accountId)
    .sort((a, b) => (b.savedRank ?? 0) - (a.savedRank ?? 0) || b.id.localeCompare(a.id))
    .flatMap((s) =>
      s.media.flatMap((m, index) =>
        m.type === 'photo'
          ? []
          : [{ key: `${s.id}:${index}`, postId: s.id, link: !!m.video, seconds: m.durationMs ? m.durationMs / 1000 : undefined }],
      ),
    );
}

/** How many X lookups the job may make today: the day's cap, within its share of the month's allowance. Pure. */
export function lookupRoom(usedThisMonth: number, cap = DAILY.lookups): number {
  const left = MONTHLY_LIMIT * JOB_SHARE - usedThisMonth;
  return Math.max(0, Math.min(cap, Math.floor(left / LOOKUP_COST + 1e-9)));
}

/**
 * What one day does, in order, within DAILY: the posts to look up on X for their video links, the posts whose videos
 * to download, and the saved videos to transcribe. Videos given up on are left out. A video's length is X's, else
 * `lengthOf` (its file's); one that would take the day past its minutes waits for a later day, one longer than a whole
 * day's minutes is `tooLong` (it needs him), and one whose length cannot be read is `unknown`. Pure but for `lengthOf`.
 */
export function planDay(input: {
  sources: Record<string, BookmarkSource>;
  accountId: string | undefined;
  saved: (key: string) => boolean;
  transcripts: BookmarkTranscripts;
  failures: DailyVideosFile['failures'];
  caps?: typeof DAILY;
  lengthOf?: (key: string) => number | undefined;
}) {
  const caps = input.caps ?? DAILY;
  const open = videos(input.sources, input.accountId).filter((v) => !input.failures[v.key]?.final);
  const lookups = [...new Set(open.filter((v) => !v.link && !input.saved(v.key)).map((v) => v.postId))].slice(0, Math.max(0, caps.lookups));
  const downloads: string[] = [];
  let files = 0;
  for (const v of open.filter((v) => v.link && !input.saved(v.key))) {
    if (files >= caps.videos) break;
    if (!downloads.includes(v.postId)) downloads.push(v.postId);
    files++;
  }
  const transcribe: (Video & { seconds: number })[] = [];
  const tooLong: string[] = [];
  const unknown: string[] = [];
  const day = caps.minutes * 60;
  let seconds = 0;
  for (const v of open.filter((v) => input.saved(v.key) && !(v.key in input.transcripts))) {
    if (seconds >= day) break;
    const length = v.seconds ?? input.lengthOf?.(v.key);
    if (length === undefined) unknown.push(v.key);
    else if (length > day) tooLong.push(v.key);
    else if (seconds + length <= day) {
      transcribe.push({ ...v, seconds: length });
      seconds += length;
    }
  }
  return { lookups, downloads, transcribe, tooLong, unknown };
}

/** A saved video's length in seconds from its container (ffprobe, run only on a video X gave no length for). */
function fileSeconds(file: string): number | undefined {
  const out = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
    encoding: 'utf-8',
    timeout: 30_000,
  });
  const seconds = Number.parseFloat(out.stdout ?? '');
  return out.status === 0 && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** Whether a failed download will fail the same way every time: the file is gone or not one it may save. */
const fileGone = (reason: string) => /^HTTP (403|404|410)\b|unexpected host|file too large/i.test(reason);

/** Records one failure of `key`: final at once when it will not change, otherwise after MAX_TRIES. */
export function noteFailure(file: DailyVideosFile, key: string, step: VideoFailure['step'], reason: string, final: boolean, now: Date) {
  const tries = (file.failures[key]?.tries ?? 0) + 1;
  file.failures[key] = { step, reason: reason.slice(0, 300), tries, final: final || tries >= MAX_TRIES, at: now.toISOString() };
}

let running = false;

/**
 * The day's pass, when a day has gone by since the last one. Never throws; the outside calls it makes are X's (the
 * lookups), X's video CDN and Google's (speech), each within DAILY.
 */
export async function saveBookmarkVideosIfDue(now = new Date()): Promise<void> {
  if (bookmarkVideosDisabled() || running) return;
  const last = readDailyVideos().lastRunAt;
  if (last && now.getTime() - Date.parse(last) < RUN_EVERY_MS) return;
  running = true;
  try {
    const state = readState();
    if (!state.accountId) return;
    // Counted as run from its start: a pass that dies is not started again the same day.
    const claimed = await withLock(() => {
      const file = readDailyVideos();
      if (file.lastRunAt && now.getTime() - Date.parse(file.lastRunAt) < RUN_EVERY_MS) return false;
      writeJson(FILE, { ...file, lastRunAt: now.toISOString() });
      return true;
    });
    if (!claimed) return;
    const notes: string[] = [];
    const outcome = { lookups: 0, saved: 0, transcribed: 0 };
    const fails: { key: string; step: VideoFailure['step']; reason: string; final: boolean }[] = [];
    const ledger = readDailyVideos();
    const lengths = new Map<string, number | undefined>();
    const plan = () => {
      const index: BookmarkMediaIndex = readMediaIndex();
      const saved = (key: string) => !!index[key] && !!localMediaFile(key.split(':')[0], Number(key.split(':')[1]));
      return planDay({
        sources: readSources(),
        accountId: state.accountId,
        saved,
        transcripts: readTranscripts(),
        failures: ledger.failures,
        caps: { ...DAILY, lookups: lookupRoom(readState().usage[billingMonth()] || 0) },
        lengthOf: (key) => {
          if (!lengths.has(key)) lengths.set(key, saved(key) ? fileSeconds(path.join(mediaDir(), index[key].file)) : undefined);
          return lengths.get(key);
        },
      });
    };

    const { lookups } = plan();
    if (lookups.length) {
      try {
        await refreshVideoLinks(lookups, fetch, MONTHLY_LIMIT * JOB_SHARE);
        outcome.lookups = lookups.length;
        // X was asked and gave no video: the post is deleted, protected, or has none. Asking again changes nothing.
        const sources = readSources();
        for (const postId of lookups) {
          const media = sources[`${state.accountId}:${postId}`]?.media ?? [];
          media.forEach((m, i) => {
            if (m.type !== 'photo' && !m.video) fails.push({ key: `${postId}:${i}`, step: 'link', reason: 'X has no video for this post (deleted, protected or none).', final: true });
          });
        }
      } catch (error) {
        notes.push(`Video links not looked up: ${(error as Error).message}`);
      }
    }

    const { downloads } = plan();
    if (downloads.length) {
      fs.mkdirSync(mediaDir(), { recursive: true, mode: 0o700 });
      // Free space is checked before each file: the downloads stop once it runs low.
      const result = await downloadVideos(downloads, fetch, () => {}, { minFreeBytes: MIN_FREE_BYTES });
      outcome.saved = result.saved;
      for (const { key, reason } of result.errors) fails.push({ key, step: 'file', reason, final: fileGone(reason) });
      if (result.stoppedFree !== undefined) {
        notes.push(`Videos not downloaded: ${(result.stoppedFree / 1024 ** 3).toFixed(1)} GB free on the data disk.`);
      }
    }

    const { transcribe, tooLong, unknown } = plan();
    for (const key of tooLong) {
      fails.push({ key, step: 'transcript', reason: `Longer than a day's ${DAILY.minutes} audio minutes: it needs him (npm run bookmarks:transcripts).`, final: true });
    }
    for (const key of unknown) fails.push({ key, step: 'transcript', reason: 'Its length could not be read from the file.', final: false });
    if (transcribe.length) {
      // Imported here: Google's clients load only on a day there is something to transcribe.
      const { speechConfigured, transcribeVideos } = await import('./transcribe.ts');
      if (!speechConfigured()) notes.push('Transcripts not made: Google Speech credentials are not configured.');
      else {
        const index = readMediaIndex();
        const queue = transcribe.map((v) => ({ key: v.key, file: path.join(mediaDir(), index[v.key].file), seconds: v.seconds }));
        try {
          const result = await transcribeVideos(queue);
          outcome.transcribed = result.transcribed;
          for (const { key, reason } of result.failed) fails.push({ key, step: 'transcript', reason, final: false });
        } catch (error) {
          notes.push(`Transcripts not made: ${(error as Error).message}`);
        }
      }
    }

    await withLock(() => {
      const file = readDailyVideos();
      for (const f of fails) noteFailure(file, f.key, f.step, f.reason, f.final, now);
      // A video saved or transcribed since it failed is no longer a failure.
      const index = readMediaIndex(),
        transcripts = readTranscripts();
      for (const key of Object.keys(file.failures)) if (index[key] && key in transcripts) delete file.failures[key];
      file.lastRun = { ...outcome, notes };
      writeJson(FILE, file);
    });
    console.log(`Bookmark videos: ${JSON.stringify({ ...outcome, failed: fails.length, notes })}`);
  } catch (error) {
    console.error(`Bookmark videos pass failed: ${(error as Error).message}`);
  } finally {
    running = false;
  }
}
