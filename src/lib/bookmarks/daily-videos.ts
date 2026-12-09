// Once a day the bookmark worker (scripts/bookmarks-worker.ts) saves the videos of bookmarked posts that lack them,
// and their transcripts, newest bookmark first, within a daily cap (Adamya, Dec 9 2026: "Save all, on a schedule").
// What it costs: an X lookup of a post imported before video links were asked for is $0.005 (within the local monthly
// allowance, sync.ts); the MP4 downloads are free (~20 MB each); Google speech-to-text is ~$0.016 an audio minute.
// So a day spends at most DAILY.lookups × $0.005 + about DAILY.minutes × $0.016, and the backlog clears over days.
// A video that failed for a reason that will not change (X has no video for it: deleted, protected, none; its file
// is gone or too large) is never tried again; any other failure is tried again on later days, MAX_TRIES in all.
// BOOKMARK_VIDEOS_DISABLED=1 turns it off.
import fs from 'node:fs';
import path from 'node:path';
import type { BookmarkMediaIndex, BookmarkSource, BookmarkTranscripts } from './types.ts';
import { readJson, readMediaIndex, readSources, readState, readTranscripts, withLock, writeJson } from './store.ts';
import { downloadVideos, localMediaFile, mediaDir } from './media.ts';
import { refreshVideoLinks } from './sync.ts';

export const DAILY = {
  lookups: 100, // posts looked up on X for their video links: $0.50
  videos: 60, // videos downloaded: ~1.2 GB
  minutes: 60, // audio minutes transcribed: ~$0.96 (the last video of the day may run past it)
};
export const MAX_TRIES = 3;
export const RUN_EVERY_MS = 24 * 60 * 60_000;
/** Downloads wait while the data disk has less free than this. */
export const MIN_FREE_BYTES = 5 * 1024 ** 3;
/** A video of unknown length counts as this much against the day's minutes. */
const UNKNOWN_SECONDS = 120;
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

/**
 * What one day does, in order, within DAILY: the posts to look up on X for their video links, the posts whose videos
 * to download, and the saved videos to transcribe. Videos given up on are left out. Pure.
 */
export function planDay(input: {
  sources: Record<string, BookmarkSource>;
  accountId: string | undefined;
  saved: (key: string) => boolean;
  transcripts: BookmarkTranscripts;
  failures: DailyVideosFile['failures'];
  caps?: typeof DAILY;
}) {
  const caps = input.caps ?? DAILY;
  const open = videos(input.sources, input.accountId).filter((v) => !input.failures[v.key]?.final);
  const lookups = [...new Set(open.filter((v) => !v.link && !input.saved(v.key)).map((v) => v.postId))].slice(0, caps.lookups);
  const downloads: string[] = [];
  let files = 0;
  for (const v of open.filter((v) => v.link && !input.saved(v.key))) {
    if (files >= caps.videos) break;
    if (!downloads.includes(v.postId)) downloads.push(v.postId);
    files++;
  }
  const transcribe: Video[] = [];
  let seconds = 0;
  for (const v of open.filter((v) => input.saved(v.key) && !(v.key in input.transcripts))) {
    if (seconds >= caps.minutes * 60) break;
    transcribe.push(v);
    seconds += v.seconds ?? UNKNOWN_SECONDS;
  }
  return { lookups, downloads, transcribe };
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
    const plan = () => {
      const index: BookmarkMediaIndex = readMediaIndex();
      return planDay({
        sources: readSources(),
        accountId: state.accountId,
        saved: (key) => !!index[key] && !!localMediaFile(key.split(':')[0], Number(key.split(':')[1])),
        transcripts: readTranscripts(),
        failures: ledger.failures,
      });
    };

    const { lookups } = plan();
    if (lookups.length) {
      try {
        await refreshVideoLinks(lookups);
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
      const free = (() => {
        const s = fs.statfsSync(mediaDir());
        return s.bavail * s.bsize;
      })();
      if (free < MIN_FREE_BYTES) notes.push(`Videos not downloaded: ${(free / 1024 ** 3).toFixed(1)} GB free on the data disk.`);
      else {
        const result = await downloadVideos(downloads);
        outcome.saved = result.saved;
        for (const { key, reason } of result.errors) fails.push({ key, step: 'file', reason, final: fileGone(reason) });
      }
    }

    const { transcribe } = plan();
    if (transcribe.length) {
      // Imported here: Google's clients load only on a day there is something to transcribe.
      const { speechConfigured, transcribeVideos } = await import('./transcribe.ts');
      if (!speechConfigured()) notes.push('Transcripts not made: Google Speech credentials are not configured.');
      else {
        const index = readMediaIndex();
        const queue = transcribe.map((v) => ({ key: v.key, file: path.join(mediaDir(), index[v.key].file), seconds: v.seconds ?? 0 }));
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
