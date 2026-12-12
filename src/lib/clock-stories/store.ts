// The phone clock's stories (see ./types.ts): <data>/clock-stories/stories.json and the pictures in images/.
// OpenClaw writes them through scripts/clock-stories.ts; the Journal only reads them (GET /api/clock/stories).
// Each read-modify-write holds stories.json.lock, as the action cards do, since the CLI is a second process.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { backendDataDir, writeJsonFileAtomic } from '../backend-data.ts';
import { imageStore } from '../images/store.ts';
import { lockOwner, ownerGone } from '../lock-owner.ts';
import { readPicture, type Picture } from './pictures.ts';
import { STORY_KINDS, STORY_PACE_SECONDS, type ClockStoriesView, type ShownStory, type Story } from './types.ts';

export class ClockStoryError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

interface StoreFile {
  version: 1;
  stories: Story[];
}

export const clockStoriesDir = () => path.join(backendDataDir(), 'clock-stories');
const storiesFile = () => path.join(clockStoriesDir(), 'stories.json');
export const clockImages = imageStore(() => path.join(clockStoriesDir(), 'images'));

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LIFE_MS = 36 * 60 * 60 * 1000;
const KEEP_MS = 7 * DAY_MS;
export const MAX_STORIES = 12;

export function readStories(): Story[] {
  try {
    return (JSON.parse(fs.readFileSync(storiesFile(), 'utf8')) as StoreFile).stories;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new ClockStoryError('Clock story storage could not be read. Check clock-stories/stories.json.', 500);
  }
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function locked<T>(fn: () => T): T {
  fs.mkdirSync(clockStoriesDir(), { recursive: true });
  const lock = `${storiesFile()}.lock`;
  let owned = false;
  for (let n = 0; n < 250 && !owned; n++) {
    try {
      fs.writeFileSync(lock, lockOwner(), { flag: 'wx' });
      owned = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      try {
        // A holder that died left its file; one that has not signed it yet gets 30 s to do so.
        const owner = fs.readFileSync(lock, 'utf8');
        if (owner.trim() ? ownerGone(owner) : Date.now() - fs.statSync(lock).mtimeMs > 30_000) fs.rmSync(lock, { force: true });
      } catch {
        /* Released meanwhile. */
      }
      pause(20);
    }
  }
  if (!owned) throw new ClockStoryError('Clock stories are busy. Try again shortly.', 503);
  try {
    return fn();
  } finally {
    try {
      if (fs.readFileSync(lock, 'utf8') === lockOwner()) fs.rmSync(lock, { force: true });
    } catch {
      /* Already gone. */
    }
  }
}

function writeStories(stories: Story[]) {
  writeJsonFileAtomic(storiesFile(), { version: 1, stories } satisfies StoreFile);
}

export const isActive = (s: Story, now: Date) => !s.retiredAt && Date.parse(s.expiresAt) > now.getTime();

/** The stories on the clock now, in the order they were written. */
export function activeStories(now = new Date()): Story[] {
  return readStories().filter((s) => isActive(s, now));
}

// ───────────── what a writer sends ─────────────

// Control characters, the invisible ones that reorder or hide text, and markup: the clock shows plain text only.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const MARKUP_RE = /<\/?[a-z!][^>]*>|&[a-z]+;|&#\d+;/i;

const text = (max: number, min = 1) => z.string().superRefine((value, ctx) => {
  const v = value.trim();
  if (CONTROL_RE.test(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'has a control or invisible character; plain text only' });
  else if (MARKUP_RE.test(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'has markup (an HTML tag or entity); plain text only' });
  else if (v.length < min) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'is empty' });
  else if ([...v].length > max) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `too long (${[...v].length} > ${max})` });
}).transform((value) => value.trim());

const https = z.string().trim().max(2000).refine((value) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}, 'must be an https:// address');

// On input a picture is a local file path, an https:// address, or a stored picture's name.
const pictureRef = z.string().trim().min(1, 'is empty').max(2000).refine((value) => !CONTROL_RE.test(value), 'has a control character');

const item = z.object({
  figure: text(8).optional(),
  headline: text(70),
  source: text(30).optional(),
  image: pictureRef.optional(),
  imageAlt: text(160).optional(),
}).strict();

export const storyInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{3,60}$/, 'use 3 to 60 lowercase letters, digits and dashes'),
  kind: z.enum(STORY_KINDS),
  label: text(24),
  topic: text(20).optional(),
  headline: text(90).optional(),
  dek: text(140).optional(),
  figure: z.object({ from: text(8).optional(), to: text(8) }).strict().optional(),
  items: z.array(item).optional(),
  image: pictureRef.optional(),
  imageAlt: text(160).optional(),
  source: z.object({ name: text(40), note: text(30).optional(), url: https.optional() }).strict(),
  expiresAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'must be an ISO date and time').optional(),
}).strict().superRefine((s, ctx) => {
  const issue = (pathTo: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: pathTo, message });
  if (s.kind === 'rundown') {
    if (s.headline !== undefined) issue(['headline'], 'a rundown has no headline of its own; put each one in items');
    if (!s.items) issue(['items'], 'a rundown needs 2 to 4 items');
    else if (s.items.length < 2 || s.items.length > 4) issue(['items'], `a rundown needs 2 to 4 items (it has ${s.items.length})`);
  } else {
    if (s.headline === undefined) issue(['headline'], `required for a ${s.kind}`);
    if (s.items !== undefined) issue(['items'], 'only a rundown has items');
  }
  if (s.kind === 'number' && !s.figure) issue(['figure'], 'required for a number (e.g. {"from":"44%","to":"84%"})');
  if (s.kind !== 'number' && s.figure) issue(['figure'], 'only a number has a figure; a rundown item has its own');
  if (s.image !== undefined && s.imageAlt === undefined) issue(['imageAlt'], 'required when image is set: say what the picture shows');
  if (s.image === undefined && s.imageAlt !== undefined) issue(['imageAlt'], 'there is no image to describe');
  s.items?.forEach((it, i) => {
    if (it.image === undefined && it.imageAlt !== undefined) issue(['items', i, 'imageAlt'], 'there is no image to describe');
  });
});
export type StoryInput = z.input<typeof storyInput>;
type ParsedStory = z.output<typeof storyInput>;

const idOf = (value: unknown) =>
  value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? (value as { id: string }).id : '?';

function parseStory(value: unknown, now: Date): ParsedStory {
  const r = storyInput.safeParse(value);
  if (!r.success) {
    throw new ClockStoryError(r.error.issues.map((issue) => `${issue.path.join('.') || 'story'}: ${issue.message}`).join('; '));
  }
  if (r.data.expiresAt && Date.parse(r.data.expiresAt) <= now.getTime()) throw new ClockStoryError('expiresAt: already past');
  return r.data;
}

/** A story checked with its pictures read, ready to store. */
interface Prepared {
  input: ParsedStory;
  pictures: Map<string, Picture>;
}

async function prepare(value: unknown, now: Date): Promise<Prepared> {
  const input = parseStory(value, now);
  const pictures = new Map<string, Picture>();
  const refs: [string, string][] = [];
  if (input.image) refs.push(['image', input.image]);
  input.items?.forEach((it, i) => { if (it.image) refs.push([`items.${i}.image`, it.image]); });
  for (const [field, ref] of refs) {
    if (pictures.has(ref)) continue;
    try {
      pictures.set(ref, await readPicture(ref, clockImages.filePath));
    } catch (e) {
      throw new ClockStoryError(`${field}: the picture could not be used: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { input, pictures };
}

export interface StoryCheck {
  id: string;
  ok: boolean;
  error?: string;
}

/** Checks every story and its pictures (fetching them), and says which are good. Stores nothing. */
async function checkAll(values: unknown[], now: Date, activeIds: Set<string> | null): Promise<{ checks: StoryCheck[]; prepared: Prepared[] }> {
  const checks: StoryCheck[] = [];
  const prepared: Prepared[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const id = idOf(value);
    try {
      if (seen.has(id)) throw new ClockStoryError(`id: ${id} is used twice in this file`);
      seen.add(id);
      if (activeIds?.has(id)) throw new ClockStoryError(`id: ${id} is already on the clock; retire it first or pick another id`);
      prepared.push(await prepare(value, now));
      checks.push({ id, ok: true });
    } catch (e) {
      checks.push({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { checks, prepared };
}

function failed(checks: StoryCheck[]): ClockStoryError {
  const bad = checks.filter((c) => !c.ok);
  return new ClockStoryError(`Nothing was written: ${bad.length} of ${checks.length} ${checks.length === 1 ? 'story is' : 'stories are'} invalid. ` +
    bad.map((c) => `${c.id}: ${c.error}`).join(' | '));
}

function countCheck(values: unknown[], min: number) {
  if (values.length < min) throw new ClockStoryError(`The file has no stories (give 1 to ${MAX_STORIES}).`);
  if (values.length > MAX_STORIES) throw new ClockStoryError(`At most ${MAX_STORIES} stories at once (the file has ${values.length}).`);
}

/** What `set` or `add` would do with these stories, pictures included; writes nothing. */
export async function validateStories(values: unknown[], mode: 'set' | 'add' = 'set', now = new Date()) {
  const active = mode === 'add' ? new Set(activeStories(now).map((s) => s.id)) : null;
  const { checks } = await checkAll(values, now, active);
  const room = mode === 'add' ? MAX_STORIES - (active?.size ?? 0) : MAX_STORIES;
  return {
    valid: checks.every((c) => c.ok) && values.length >= 1 && values.length <= room,
    ...(values.length > room ? { error: `At most ${MAX_STORIES} stories on the clock at once; this would make ${values.length + MAX_STORIES - room}.` } : {}),
    stories: checks,
  };
}

/** Saves the pictures and turns prepared stories into stored ones. Returns the stories and the names saved. */
function materialize(prepared: Prepared[], now: Date): { stories: Story[]; saved: string[] } {
  const saved: string[] = [];
  const names = new Map<string, string>();
  try {
    const nameOf = (ref: string, picture: Picture) => {
      let name = names.get(ref);
      if (!name) {
        [name] = clockImages.save([picture]);
        names.set(ref, name);
        saved.push(name);
      }
      return name;
    };
    const stories = prepared.map(({ input, pictures }): Story => {
      const { expiresAt, image, items, ...rest } = input;
      return {
        ...rest,
        ...(image ? { image: nameOf(image, pictures.get(image)!) } : {}),
        ...(items ? { items: items.map((it) => ({ ...it, ...(it.image ? { image: nameOf(it.image, pictures.get(it.image)!) } : {}) })) } : {}),
        createdAt: now.toISOString(),
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : new Date(now.getTime() + DEFAULT_LIFE_MS).toISOString(),
      };
    });
    return { stories, saved };
  } catch (e) {
    clockImages.remove(saved);
    throw e;
  }
}

const picturesOf = (s: Story) => [s.image, ...(s.items ?? []).map((it) => it.image)].filter((name): name is string => !!name);

/** Drops stories off the clock for more than 7 days, and every picture no kept story uses. */
function prune(stories: Story[], now: Date): Story[] {
  const kept = stories.filter((s) => {
    const ended = Math.min(Date.parse(s.retiredAt ?? s.expiresAt), Date.parse(s.expiresAt));
    return now.getTime() - ended <= KEEP_MS;
  });
  const used = new Set(kept.flatMap(picturesOf));
  const dir = path.join(clockStoriesDir(), 'images');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  clockImages.remove(files.filter((name) => !used.has(name)));
  return kept;
}

/**
 * Replaces the stories on the clock: checks all of them and their pictures first and writes nothing if any is invalid;
 * otherwise retires every active story and adds these, in this order.
 */
export async function setStories(values: unknown[], now = new Date()): Promise<{ retired: string[]; added: Story[] }> {
  countCheck(values, 1);
  const { checks, prepared } = await checkAll(values, now, null);
  if (checks.some((c) => !c.ok)) throw failed(checks);
  return locked(() => {
    const { stories: added, saved } = materialize(prepared, now);
    try {
      const at = now.toISOString();
      const retired: string[] = [];
      const stories = readStories().map((s) => {
        if (!isActive(s, now)) return s;
        retired.push(s.id);
        return { ...s, retiredAt: at };
      });
      writeStories(prune([...stories, ...added], now));
      return { retired, added };
    } catch (e) {
      clockImages.remove(saved);
      throw e;
    }
  });
}

/** Adds stories after the ones on the clock (ids must not be on it already). All or nothing. */
export async function addStories(values: unknown[], now = new Date()): Promise<{ added: Story[] }> {
  countCheck(values, 1);
  const before = activeStories(now);
  if (before.length + values.length > MAX_STORIES) {
    throw new ClockStoryError(`At most ${MAX_STORIES} stories on the clock at once: ${before.length} are on it, the file adds ${values.length}.`);
  }
  const { checks, prepared } = await checkAll(values, now, new Set(before.map((s) => s.id)));
  if (checks.some((c) => !c.ok)) throw failed(checks);
  return locked(() => {
    const current = readStories();
    const clash = prepared.find((p) => current.some((s) => s.id === p.input.id && isActive(s, now)));
    if (clash) throw new ClockStoryError(`id: ${clash.input.id} is already on the clock; nothing was written.`, 409);
    const { stories: added, saved } = materialize(prepared, now);
    try {
      writeStories([...current, ...added]);
      return { added };
    } catch (e) {
      clockImages.remove(saved);
      throw e;
    }
  });
}

/** Takes one story off the clock. */
export function retireStory(id: string, now = new Date()): Story {
  return locked(() => {
    const stories = readStories();
    const i = stories.findIndex((s) => s.id === id && isActive(s, now));
    if (i < 0) throw new ClockStoryError(`No story with id ${id} is on the clock.`, 404);
    stories[i] = { ...stories[i], retiredAt: now.toISOString() };
    writeStories(stories);
    return stories[i];
  });
}

/** `list --all`: every story of the last 7 days, retired and expired ones too, newest first, with its state. */
export function recentStories(now = new Date()) {
  return readStories()
    .filter((s) => now.getTime() - Date.parse(s.createdAt) <= KEEP_MS)
    .map((s) => ({ ...s, state: s.retiredAt ? 'retired' : Date.parse(s.expiresAt) <= now.getTime() ? 'expired' : 'active' }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const imageUrl = (name: string) => `/api/clock/images/${name}`;

/** What the clock shows: the active stories, each picture with its address. */
export function clockStoriesView(now = new Date()): ClockStoriesView {
  return {
    paceSeconds: STORY_PACE_SECONDS,
    stories: activeStories(now).map((s): ShownStory => ({
      ...s,
      ...(s.image ? { imageUrl: imageUrl(s.image) } : {}),
      ...(s.items ? { items: s.items.map((it) => ({ ...it, ...(it.image ? { imageUrl: imageUrl(it.image) } : {}) })) } : {}),
    })),
  };
}
