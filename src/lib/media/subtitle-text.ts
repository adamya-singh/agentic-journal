// Text subtitles for downloads whose English subtitles are pictures. The PS4's Jellyfin client (Switchfin) covers the
// screen in blue when the subtitle it plays is a Blu-ray picture subtitle (PGS). So after each import the acquisition
// worker looks at every video in the library, and where the subtitle that plays by default is a picture, or the only
// English subtitles are pictures, it reads that picture track into text (OCR, scripts/media-subtitles.ts in a child
// process) and saves `<video name>.en.default.srt` beside the video, which Jellyfin then plays by default.
//
// What it has looked at lives in media/subtitles.json (file, size, mtime, outcome), so each file is read once, a
// restart loses nothing and a failure waits longer each time. It never touches the video (the files are hard links
// still seeding), never writes over a subtitle file it did not write, and removes its own file when the video goes.
// Each pass also records what Jellyfin would play by default for the PS4 user, which the media.subtitles-text live
// check reads.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mediaRoot, withLock } from './store.ts';
import { assertStorage } from './acquisition-storage.ts';
import { stackConfig, type StackConfig } from './stack-config.ts';
import { jellyCall } from './stack-clients.ts';
import { SUBTITLE_FLAGS } from './library.ts';

const run = promisify(execFile);
const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts)$/i;
const SIDECAR = /\.(srt|vtt|ass|ssa)$/i;
const PARTIAL = /\.(part|crdownload|!qb|tmp|download)$/i;
/** What this step writes beside a video: English, and the track Jellyfin plays by default. */
export const OURS = '.en.default.srt';
/** Picture subtitle codecs as ffprobe and Jellyfin name them. Only PGS can be read here. */
const PICTURE = new Set(['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'dvdsub', 'dvb_subtitle', 'dvbsub', 'xsub']);
const PGS = new Set(['hdmv_pgs_subtitle', 'pgssub']);
/** The Jellyfin user the PS4 plays as; its default subtitle is the one that matters. */
export const PS4_USER = 'ps4';
/** Waits after a failure before the file is read again: an hour, 6 hours, a day, three days, then weekly. */
export const RETRY_GAPS_MS = [1, 6, 24, 72, 168].map((h) => h * 3_600_000);
/** How often the pass asks Jellyfin what it would play by default (the listing is a few MB). */
const SNAPSHOT_EVERY_MS = 10 * 60_000;
/** A file changed this recently may still be being written. */
const SETTLE_MS = 2 * 60_000;

export interface SubStream {
  index: number;
  codec: string;
  lang?: string;
  title?: string;
  isDefault: boolean;
  isForced: boolean;
  /** Packets in the track, from the muxer's statistics tags, when it wrote them. */
  frames?: number;
}
/**
 * What a file needs: nothing (`text`: no picture plays by default and English text is there or no English at all),
 * its English text track copied out as the default (`copy`), its English PGS track read (`read`), or nothing this
 * step can do (`unreadable`).
 */
export type SubtitlePlan =
  | { kind: 'text' }
  | { kind: 'copy'; track: number }
  | { kind: 'read'; track: number }
  | { kind: 'unreadable'; why: string };

export type SubtitleOutcome = 'text' | 'made' | 'unreadable' | 'failed';
export interface SubtitleRecord {
  size: number;
  mtimeMs: number;
  outcome: SubtitleOutcome;
  at: string;
  /** Why it failed, or why it cannot be read. */
  why?: string;
  /** The file it wrote, under the library, and its size and mtime then: a file that changed since is not its own. */
  srt?: { rel: string; size: number; mtimeMs: number };
  /** Where the text came from: the stream index, and whether it was read from pictures or copied from text. */
  track?: number;
  from?: 'pictures' | 'text';
  cues?: number;
  /** What Jellyfin said after the refresh: the new track is the default, listed but not default, not listed. */
  jellyfin?: 'default' | 'listed' | 'not listed' | 'not set up' | 'not in Jellyfin' | 'failed';
  attempts?: number;
  retryAt?: string;
}
/** What Jellyfin would play by default for the PS4 user, for every file it lists: only the picture ones are kept. */
export interface JellyfinDefaults {
  at: string;
  user: string;
  files: number;
  picture: { rel: string; title: string; codec: string; mtime?: string }[];
}
export interface SubtitleStore {
  version: 1;
  /** By the video's path under <dataRoot>/library, as Jellyfin's /data/library/... path ends. */
  files: Record<string, SubtitleRecord>;
  passAt?: string;
  jellyfin?: JellyfinDefaults;
}

const storeFile = () => path.join(mediaRoot(), 'subtitles.json');
export function readSubtitleStore(): SubtitleStore {
  try {
    return JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, files: {} };
    throw new Error('Subtitle storage could not be read. Restore it before continuing.');
  }
}
/** Read, change and write the store under its own lock, written whole and renamed into place. */
export function withSubtitleStore<T>(fn: (s: SubtitleStore) => T | Promise<T>) {
  return withLock(async () => {
    const s = readSubtitleStore();
    const value = await fn(s);
    const temp = `${storeFile()}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(s) + '\n', { mode: 0o600 });
    fs.renameSync(temp, storeFile());
    return value;
  }, 'subtitles');
}

const english = (lang?: string) => !!lang && /^(en|eng|english)$/i.test(lang);
const signsOnly = (s: SubStream) => s.isForced || /sign|song|forced/i.test(s.title ?? '');
/** The fullest of several tracks: a full one before signs and songs, then the most packets, then the first. */
function fullest(streams: SubStream[]): SubStream {
  const full = streams.filter((s) => !signsOnly(s));
  const pool = full.length ? full : streams;
  return pool.reduce((best, s) => ((s.frames ?? 0) > (best.frames ?? 0) ? s : best));
}

/**
 * The language words of a sidecar subtitle's name after the video's stem: "Name.en.default.srt" is ['en'] with
 * the flag default, "Name.srt" is [] (untagged).
 */
export function sidecarTags(name: string, stem: string): { lang?: string; flags: string[] } {
  const words = name.slice(stem.length).replace(SIDECAR, '').toLowerCase().split(/[._-]+/).filter(Boolean);
  return { lang: words.find((w) => !SUBTITLE_FLAGS.has(w)), flags: words.filter((w) => SUBTITLE_FLAGS.has(w)) };
}

/**
 * Decides what a file needs from its subtitle streams and the subtitle files beside it (their names, which start
 * with the video's stem). Pure.
 *
 * It needs English text as the default when the subtitle that plays by default is a picture (the first stream
 * flagged default), or when its only English subtitles are pictures (Jellyfin then picks a picture for the PS4 user
 * too: The Dark Knight had no default flag and played PGS). An English text file beside it flagged default settles
 * it; untagged sidecars count as English.
 */
export function planSubtitles(streams: SubStream[], sidecars: string[], stem: string): SubtitlePlan {
  const picture = (s: SubStream) => PICTURE.has(s.codec);
  const sides = sidecars.map((n) => sidecarTags(n, stem)).filter((t) => !t.lang || english(t.lang));
  if (sides.some((t) => t.flags.includes('default'))) return { kind: 'text' };
  const first = streams.find((s) => s.isDefault);
  const pictureDefault = !!first && picture(first);
  const englishPictures = streams.filter((s) => picture(s) && english(s.lang));
  const englishText = streams.filter((s) => !picture(s) && english(s.lang));
  const onlyPictures = englishPictures.length > 0 && !englishText.length && !sides.length;
  if (!pictureDefault && !onlyPictures) return { kind: 'text' };
  // A picture plays by default but English text is inside the file: copying it beats reading pictures.
  if (englishText.length) return { kind: 'copy', track: fullest(englishText).index };
  const pgs = englishPictures.filter((s) => PGS.has(s.codec));
  if (pgs.length) return { kind: 'read', track: fullest(pgs).index };
  if (englishPictures.length)
    return { kind: 'unreadable', why: `its English subtitles are ${englishPictures[0].codec} pictures, and only Blu-ray (PGS) pictures can be read` };
  return { kind: 'unreadable', why: `its default subtitle is a ${first?.lang || 'untagged'} ${first?.codec} picture and it has no English subtitles` };
}

interface FfSub {
  index: number;
  codec_name?: string;
  tags?: Record<string, string>;
  disposition?: { default?: number; forced?: number };
}
/** The subtitle streams of a file, with what decides the plan. */
export async function probeSubtitles(abs: string): Promise<SubStream[]> {
  const { stdout } = await run(
    'nice',
    ['-n', '15', 'ffprobe', '-v', 'error', '-select_streams', 's', '-print_format', 'json', '-show_streams', abs],
    { maxBuffer: 8 << 20, timeout: 120_000 },
  );
  const streams = (JSON.parse(stdout) as { streams?: FfSub[] }).streams ?? [];
  return streams.map((s) => {
    const tags = Object.fromEntries(Object.entries(s.tags ?? {}).map(([k, v]) => [k.toUpperCase(), v]));
    const frames = Number(tags.NUMBER_OF_FRAMES ?? tags['NUMBER_OF_FRAMES-ENG']);
    return {
      index: s.index,
      codec: s.codec_name || '',
      lang: tags.LANGUAGE,
      title: tags.TITLE,
      isDefault: !!s.disposition?.default,
      isForced: !!s.disposition?.forced,
      frames: Number.isFinite(frames) ? frames : undefined,
    };
  });
}

/** Every video file under the library's folders, by its path under the library. Hidden folders are skipped. */
export function libraryVideos(library: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile() && VIDEO.test(e.name) && !PARTIAL.test(e.name)) out.push(path.relative(library, abs));
    }
  };
  walk(library);
  return out.sort();
}

const stemOf = (abs: string) => path.basename(abs).replace(VIDEO, '');
const oursFor = (rel: string) => rel.replace(VIDEO, '') + OURS;
/** The hidden file the text is written to before it is linked into place. */
const partFor = (abs: string) => path.join(path.dirname(abs), `.${stemOf(abs)}${OURS}.part`);

/** Whether the subtitle file a record names is still exactly the one this step wrote. */
function stillOurs(library: string, srt: SubtitleRecord['srt']): boolean {
  if (!srt) return false;
  const st = fs.statSync(path.join(library, srt.rel), { throwIfNoEntry: false });
  return !!st && st.size === srt.size && st.mtimeMs === srt.mtimeMs;
}
function removeOurs(library: string, srt: SubtitleRecord['srt']) {
  if (stillOurs(library, srt)) fs.rmSync(path.join(library, srt!.rel), { force: true });
}

/** The text of a file's subtitles as SubRip, from its picture track (read in a child process) or its text track. */
async function makeText(abs: string, plan: { kind: 'read' | 'copy'; track: number }, durationMs: number) {
  if (plan.kind === 'copy') {
    const { stdout } = await run(
      'nice',
      ['-n', '15', 'ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', abs, '-map', `0:${plan.track}`, '-c:s', 'srt', '-f', 'srt', 'pipe:1'],
      { maxBuffer: 32 << 20, timeout: 15 * 60_000 },
    );
    return stdout;
  }
  // Its own process: the OCR engine's memory is freed when it ends, a stuck read is killed at the limit, and the
  // worker's 30-second reconcile never waits on it. Reading takes about half a second a subtitle.
  const script = path.resolve(import.meta.dirname, '../../../scripts/media-subtitles.ts');
  const { stdout } = await run(
    'nice',
    ['-n', '15', process.execPath, '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, 'read', abs, String(plan.track)],
    { maxBuffer: 32 << 20, timeout: Math.max(20 * 60_000, durationMs / 2), killSignal: 'SIGKILL' },
  );
  return stdout;
}

/** Saves the text beside the video as its own file, never over one that is already there. */
function place(abs: string, text: string): fs.Stats {
  const part = partFor(abs);
  const target = abs.replace(VIDEO, '') + OURS;
  fs.writeFileSync(part, text);
  try {
    try {
      fs.linkSync(part, target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('A subtitle file it did not write is already there.');
      // A drive that cannot link: copy, still refusing to replace anything.
      fs.copyFileSync(part, target, fs.constants.COPYFILE_EXCL);
    }
  } finally {
    fs.rmSync(part, { force: true });
  }
  return fs.statSync(target);
}

interface JellyStream { Index: number; Codec?: string; IsExternal?: boolean; Path?: string; Type?: string }
interface JellySourced {
  Id: string;
  Name?: string;
  SeriesName?: string;
  Path?: string;
  MediaSources?: { Path?: string; DefaultSubtitleStreamIndex?: number; MediaStreams?: JellyStream[] }[];
}
const JELLY_ROOT = '/data/library/';
const jellyReady = (c: StackConfig) => c.enabled && !!c.jellyfin.adminKey;
async function ps4User(c: StackConfig) {
  const users = await jellyCall<{ Id: string; Name: string }[]>(c, 'Users', undefined, 'GET', true);
  return users.find((u) => u.Name === PS4_USER)?.Id ?? c.jellyfin.userId;
}
/** The subtitle stream Jellyfin plays by default for a source, if any. */
const defaultStream = (src: NonNullable<JellySourced['MediaSources']>[number]) =>
  src.DefaultSubtitleStreamIndex === undefined || src.DefaultSubtitleStreamIndex < 0
    ? undefined
    : src.MediaStreams?.find((s) => s.Type === 'Subtitle' && s.Index === src.DefaultSubtitleStreamIndex);

/** Every file Jellyfin lists for the PS4 user, and the ones whose default subtitle is a picture. */
export async function jellyfinDefaults(c: StackConfig, library: string, now = new Date()) {
  const user = await ps4User(c);
  const items = (
    await jellyCall<{ Items: JellySourced[] }>(
      c,
      `Users/${user}/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Fields=Path,MediaSources&EnableImages=false&EnableUserData=false&Limit=100000`,
      undefined,
      'GET',
      true,
    )
  ).Items;
  const ids = new Map<string, string>();
  const picture: JellyfinDefaults['picture'] = [];
  let files = 0;
  for (const item of items) {
    for (const src of item.MediaSources ?? []) {
      const p = src.Path ?? item.Path;
      if (!p?.startsWith(JELLY_ROOT)) continue;
      files++;
      const rel = p.slice(JELLY_ROOT.length);
      ids.set(rel, item.Id);
      const d = defaultStream(src);
      if (d && PICTURE.has((d.Codec ?? '').toLowerCase())) {
        const st = fs.statSync(path.join(library, rel), { throwIfNoEntry: false });
        picture.push({ rel, title: item.SeriesName || item.Name || rel, codec: d.Codec ?? '', mtime: st && st.mtime.toISOString() });
      }
    }
  }
  return { ids, defaults: { at: now.toISOString(), user, files, picture } satisfies JellyfinDefaults };
}

/** Asks Jellyfin to look at one item again and waits (up to a minute) for it to list the new subtitle file. */
async function refreshInJellyfin(c: StackConfig, itemId: string, srtRel: string): Promise<SubtitleRecord['jellyfin']> {
  await jellyCall(
    c,
    `Items/${itemId}/Refresh?MetadataRefreshMode=Default&ImageRefreshMode=None&ReplaceAllMetadata=false&ReplaceAllImages=false`,
    {},
    'POST',
    true,
  );
  const user = await ps4User(c);
  let seen: SubtitleRecord['jellyfin'] = 'not listed';
  for (let tries = 0; tries < 12; tries++) {
    await new Promise((r) => setTimeout(r, 5_000));
    const item = await jellyCall<JellySourced>(c, `Users/${user}/Items/${itemId}`, undefined, 'GET', true);
    const src = item.MediaSources?.[0];
    const ours = src?.MediaStreams?.find((s) => s.Type === 'Subtitle' && s.IsExternal && s.Path === JELLY_ROOT + srtRel);
    if (ours) {
      seen = src?.DefaultSubtitleStreamIndex === ours.Index ? 'default' : 'listed';
      if (seen === 'default') break;
    }
  }
  return seen;
}

export interface PassReport {
  drive: 'ok' | 'missing';
  looked: number;
  made: string[];
  failed: { file: string; why: string }[];
  unreadable: { file: string; why: string }[];
  removed: string[];
  /** Files still waiting to be read when the pass stopped at its limit. */
  waiting: number;
  jellyfin?: { files: number; picture: number } | { error: string };
}

/**
 * One pass over the library: forget videos that are gone (removing the subtitles this step wrote for them), look at
 * new and changed files, and read at most `reads` of them (one at a time, each in its own child process with its own
 * time limit), then record what Jellyfin plays by default for the PS4 user. With the media drive missing it does
 * nothing. `only` limits the pass to one file (by hand: scripts/media-subtitles.ts file), read again from scratch.
 */
export async function subtitlePass(
  opts: { c?: StackConfig; reads?: number; only?: string; now?: () => Date; snapshot?: boolean } = {},
): Promise<PassReport> {
  const c = opts.c ?? stackConfig();
  const now = opts.now ?? (() => new Date());
  const report: PassReport = { drive: 'ok', looked: 0, made: [], failed: [], unreadable: [], removed: [], waiting: 0 };
  let library: string;
  try {
    library = path.join(assertStorage(c), 'library');
  } catch {
    // The drive is gone (or is not ours): every file would look deleted, so nothing is forgotten or removed.
    return { ...report, drive: 'missing' };
  }
  return withLock(async () => {
    const videos = libraryVideos(library);
    const onDisk = new Set(videos);
    if (opts.only && !onDisk.has(opts.only)) throw new Error(`No video at ${opts.only} under the library.`);
    // Forget what is gone or changed; a subtitle this step wrote for it goes with it.
    await withSubtitleStore((s) => {
      for (const [rel, r] of Object.entries(s.files)) {
        const st = onDisk.has(rel) ? fs.statSync(path.join(library, rel), { throwIfNoEntry: false }) : undefined;
        const changed = !st || st.size !== r.size || st.mtimeMs !== r.mtimeMs || rel === opts.only;
        if (!changed) continue;
        if (r.srt && stillOurs(library, r.srt)) {
          removeOurs(library, r.srt);
          report.removed.push(r.srt.rel);
        }
        delete s.files[rel];
      }
    });
    let ids = new Map<string, string>();
    const store = readSubtitleStore();
    const due = (rel: string) => {
      const r = store.files[rel];
      return !r || (r.outcome === 'failed' && (!r.retryAt || Date.parse(r.retryAt) <= now().getTime()));
    };
    let reads = opts.reads ?? 1;
    for (const rel of opts.only ? [opts.only] : videos.filter(due)) {
      const abs = path.join(library, rel);
      const st = fs.statSync(abs, { throwIfNoEntry: false });
      // A file still being written (an import that copies rather than links) waits until it holds still.
      if (!st || (!opts.only && now().getTime() - st.mtimeMs < SETTLE_MS)) continue;
      const old = store.files[rel];
      const base = { size: st.size, mtimeMs: st.mtimeMs, at: now().toISOString() };
      let plan: SubtitlePlan;
      try {
        const sidecars = fs.readdirSync(path.dirname(abs)).filter((n) => n.startsWith(`${stemOf(abs)}.`) && SIDECAR.test(n));
        plan = planSubtitles(await probeSubtitles(abs), sidecars, stemOf(abs));
      } catch (e) {
        await fail(rel, base, old, `could not look at the file: ${(e as Error).message}`, report);
        continue;
      }
      report.looked++;
      if (plan.kind === 'text' || plan.kind === 'unreadable') {
        if (plan.kind === 'unreadable') {
          report.unreadable.push({ file: rel, why: plan.why });
          console.error(`Subtitles: ${rel} plays a picture subtitle that cannot be read: ${plan.why}.`);
        }
        await withSubtitleStore((s) => {
          s.files[rel] = { ...base, outcome: plan.kind as 'text' | 'unreadable', ...(plan.kind === 'unreadable' ? { why: plan.why } : {}) };
        });
        continue;
      }
      if (reads <= 0) {
        report.waiting++;
        continue;
      }
      reads--;
      try {
        // A part left by a run that was killed is this step's own.
        fs.rmSync(partFor(abs), { force: true });
        const durationMs = await durationOf(abs);
        const text = await makeText(abs, plan, durationMs);
        const cues = (text.match(/-->/g) ?? []).length;
        if (!cues) throw new Error('no words were read from the subtitles');
        // The file may have changed while it was read: then the text is of a file that is gone.
        const again = fs.statSync(abs);
        if (again.size !== st.size || again.mtimeMs !== st.mtimeMs) throw new Error('the video changed while it was read');
        const written = place(abs, text);
        const srt = { rel: oursFor(rel), size: written.size, mtimeMs: written.mtimeMs };
        await withSubtitleStore((s) => {
          s.files[rel] = { ...base, outcome: 'made', srt, track: plan.track, from: plan.kind === 'read' ? 'pictures' : 'text', cues };
        });
        report.made.push(srt.rel);
        if (jellyReady(c)) {
          let said: SubtitleRecord['jellyfin'];
          try {
            if (!ids.size) ids = (await jellyfinDefaults(c, library, now())).ids;
            const id = ids.get(rel);
            said = id ? await refreshInJellyfin(c, id, srt.rel) : 'not in Jellyfin';
          } catch {
            said = 'failed';
          }
          await withSubtitleStore((s) => {
            if (s.files[rel]) s.files[rel].jellyfin = said;
          });
        } else {
          await withSubtitleStore((s) => {
            if (s.files[rel]) s.files[rel].jellyfin = 'not set up';
          });
        }
      } catch (e) {
        fs.rmSync(partFor(abs), { force: true });
        await fail(rel, base, old, readable(e), report);
      }
    }
    // What the PS4 would play by default, now and then, and right after a file was made.
    const last = store.jellyfin?.at;
    if (
      jellyReady(c) &&
      opts.snapshot !== false &&
      (report.made.length || !last || now().getTime() - Date.parse(last) >= SNAPSHOT_EVERY_MS)
    ) {
      try {
        const { defaults } = await jellyfinDefaults(c, library, now());
        await withSubtitleStore((s) => {
          s.jellyfin = defaults;
        });
        report.jellyfin = { files: defaults.files, picture: defaults.picture.length };
      } catch (e) {
        report.jellyfin = { error: (e as Error).message };
      }
    }
    await withSubtitleStore((s) => {
      s.passAt = now().toISOString();
    });
    return report;
  }, 'subtitles-pass');
}

/** A failure's message without the command line (it holds the file's full path). */
function readable(e: unknown): string {
  const err = e as Error & { killed?: boolean; stderr?: string };
  if (err.killed) return 'reading took longer than its limit';
  const said = (err.stderr ?? '').trim().split('\n').at(-1);
  return (said || err.message || 'failed').slice(0, 300);
}

async function fail(
  rel: string,
  base: Pick<SubtitleRecord, 'size' | 'mtimeMs' | 'at'>,
  old: SubtitleRecord | undefined,
  why: string,
  report: PassReport,
) {
  const attempts = (old?.outcome === 'failed' ? old.attempts ?? 0 : 0) + 1;
  const retryAt = new Date(Date.parse(base.at) + RETRY_GAPS_MS[Math.min(attempts - 1, RETRY_GAPS_MS.length - 1)]).toISOString();
  report.failed.push({ file: rel, why });
  console.error(`Subtitles: could not make text for ${rel}: ${why}. Trying again after ${retryAt}.`);
  await withSubtitleStore((s) => {
    s.files[rel] = { ...base, outcome: 'failed', why, attempts, retryAt };
  });
}

async function durationOf(abs: string): Promise<number> {
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs], { timeout: 60_000 });
    const s = Number(stdout.trim());
    return Number.isFinite(s) ? s * 1000 : 0;
  } catch {
    return 0;
  }
}
