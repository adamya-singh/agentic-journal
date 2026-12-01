// tasks/far-side.json: OpenClaw's places for the far side's tasks, its slices, the tasks it wrote and its slice
// requests (types in ./types.ts). Every function is synchronous, so two requests in the server cannot interleave a
// read-modify-write; the CLI (scripts/far-side.ts) is a second process, so each write also holds
// far-side.json.lock, the way the action-card store does.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { lockOwner, ownerGone } from '@/lib/lock-owner';
import {
  DEFAULT_SLICES,
  type FarOrigin,
  type FarPlace,
  type FarSideFile,
  type FarSlice,
  type FarSliceRequest,
} from './types';

export class FarSideError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const farSidePath = () => path.join(tasksDataDir(), 'far-side.json');

const REQUESTS_KEPT = 50;
const NAME_MAX = 40;
const ABOUT_MAX = 200;
const WHY_MAX = 300;

// ───────────── reading, tolerant of anything ─────────────

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const entries = (v: unknown): [string, Obj][] =>
  Object.entries(obj(v) ?? {}).flatMap(([k, e]) => (obj(e) ? [[k, obj(e)!] as [string, Obj]] : []));

function readSlices(raw: unknown): FarSlice[] {
  if (!Array.isArray(raw)) return DEFAULT_SLICES.map((s) => ({ ...s }));
  const seen = new Set<string>();
  const out: FarSlice[] = [];
  for (const item of raw) {
    const o = obj(item);
    const key = str(o?.key)?.trim();
    if (!o || !key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: str(o.name) ?? '', about: str(o.about) ?? '', fluid: o.fluid === true, since: str(o.since) ?? '' });
  }
  return out.length ? out : DEFAULT_SLICES.map((s) => ({ ...s }));
}

function readPlace(o: Obj): FarPlace | null {
  const score = typeof o.score === 'number' && Number.isFinite(o.score) ? Math.min(100, Math.max(0, o.score)) : null;
  const slice = str(o.slice);
  if (score === null || !slice) return null;
  return { score, slice, why: str(o.why) ?? '', fingerprint: str(o.fingerprint) ?? '', at: str(o.at) ?? '' };
}

function readOrigin(o: Obj): FarOrigin | null {
  const key = str(o.key), source = str(o.source), createdAt = str(o.createdAt);
  if (o.by !== 'openclaw' || !key || !source || !createdAt) return null;
  const post = obj(o.post);
  const postOk = post && [post.author, post.handle, post.text, post.url].every((v) => typeof v === 'string');
  return {
    by: 'openclaw', key, source,
    ...(str(o.link) ? { link: str(o.link) } : {}),
    ...(postOk ? { post: { author: post.author as string, handle: post.handle as string, text: post.text as string, url: post.url as string } } : {}),
    ...(str(o.cardId) ? { cardId: str(o.cardId) } : {}),
    createdAt,
    ...(str(o.approvedAt) ? { approvedAt: str(o.approvedAt) } : {}),
  };
}

function readRequest(o: Obj): FarSliceRequest | null {
  const id = str(o.id), sliceKey = str(o.sliceKey), status = str(o.status);
  if (!id || !sliceKey || (status !== 'open' && status !== 'accepted' && status !== 'declined')) return null;
  return {
    id, sliceKey, name: str(o.name) ?? '', about: str(o.about) ?? '', why: str(o.why) ?? '', at: str(o.at) ?? '', status,
    ...(str(o.notifiedAt) ? { notifiedAt: str(o.notifiedAt) } : {}),
    ...(typeof o.notifyTries === 'number' && Number.isFinite(o.notifyTries) && o.notifyTries > 0 ? { notifyTries: Math.floor(o.notifyTries) } : {}),
  };
}

/** The file with every field present and every entry well-formed; anything else in it is dropped. */
export function normalizeFarSide(raw: unknown): FarSideFile {
  const o = obj(raw) ?? {};
  const places: Record<string, FarPlace> = {};
  for (const [id, e] of entries(o.places)) { const p = readPlace(e); if (p) places[id] = p; }
  const origin: Record<string, FarOrigin> = {};
  for (const [id, e] of entries(o.origin)) { const r = readOrigin(e); if (r) origin[id] = r; }
  const withdrawn: FarSideFile['withdrawn'] = {};
  for (const [key, e] of entries(o.withdrawn)) {
    withdrawn[key] = { at: str(e.at) ?? '', why: str(e.why) ?? '', ...(str(e.title) ? { title: str(e.title) } : {}) };
  }
  const rankFailures: Record<string, number> = {};
  for (const [id, n] of Object.entries(obj(o.rankFailures) ?? {})) {
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) rankFailures[id] = Math.floor(n);
  }
  const meta = obj(o.meta) ?? {};
  const runs = obj(meta.rankRuns);
  const rankRuns = runs && str(runs.day) && typeof runs.count === 'number' && Number.isFinite(runs.count)
    ? { day: str(runs.day)!, count: runs.count, lastAt: str(runs.lastAt) ?? '' }
    : null;
  return {
    version: 1,
    slices: readSlices(o.slices),
    places,
    head: [...new Set(Array.isArray(o.head) ? o.head.filter((id): id is string => typeof id === 'string') : [])],
    origin,
    withdrawn,
    requests: (Array.isArray(o.requests) ? o.requests : []).flatMap((r) => { const q = obj(r) && readRequest(obj(r)!); return q ? [q] : []; }),
    rankFailures,
    meta: { rankRuns, lastCompassPeriod: str(meta.lastCompassPeriod) ?? null, headKey: str(meta.headKey) ?? null },
  };
}

/** The far-side file; a fresh one with the default slices when it is missing or unreadable. */
export function readFarSide(): FarSideFile {
  try {
    return normalizeFarSide(JSON.parse(fs.readFileSync(farSidePath(), 'utf8')));
  } catch {
    return normalizeFarSide(null);
  }
}

// ───────────── writing, under the cross-process lock ─────────────

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function locked<T>(fn: () => T): T {
  fs.mkdirSync(tasksDataDir(), { recursive: true });
  const lock = `${farSidePath()}.lock`;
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
  if (!owned) throw new FarSideError('The far side is busy. Try again shortly.', 503);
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

/** Read, change and write the file as one step. When `fn` throws, nothing is written. */
export function mutateFarSide<T>(fn: (d: FarSideFile) => T): T {
  return locked(() => {
    const data = readFarSide();
    const result = fn(data);
    writeJsonFileAtomic(farSidePath(), data);
    return result;
  });
}

// ───────────── helpers for the routes and the CLI ─────────────

const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);

/** He approved a task OpenClaw wrote. Null (and nothing written) when OpenClaw did not write it. */
export function approveTask(taskId: string, now = new Date()): FarOrigin | null {
  if (!readFarSide().origin[taskId]) return null;
  return mutateFarSide((d) => {
    const origin = d.origin[taskId];
    if (!origin) return null;
    origin.approvedAt ??= now.toISOString();
    return { ...origin };
  });
}

/** Drops the places of every task in a slice, so they are ranked again. */
function clearSlice(d: FarSideFile, key: string) {
  const gone = new Set<string>();
  for (const [id, place] of Object.entries(d.places)) if (place.slice === key) { delete d.places[id]; gone.add(id); }
  if (gone.size) d.head = d.head.filter((id) => !gone.has(id));
}

/**
 * OpenClaw names one of its two fluid slices (an empty name gives it up). When the name changes, the tasks placed
 * in it are ranked again, since they were placed for what it used to be.
 */
export function setFluidSlice(key: string, name: string, about: string, now = new Date()): FarSlice {
  return mutateFarSide((d) => {
    const slice = d.slices.find((s) => s.key === key);
    if (!slice) throw new FarSideError(`No slice ${key}.`, 404);
    if (!slice.fluid) throw new FarSideError(`${key} is Adamya's slice, not a fluid one. Ask with a slice request instead.`);
    const nextName = clean(name, NAME_MAX);
    const nextAbout = clean(about, ABOUT_MAX);
    if (nextName && !nextAbout) throw new FarSideError('A named slice needs an about line.');
    if (nextName !== slice.name) { clearSlice(d, key); slice.since = now.toISOString(); }
    slice.name = nextName;
    slice.about = nextName ? nextAbout : '';
    return { ...slice };
  });
}

/** OpenClaw asks to repurpose one of his slices. One open request at a time. */
export function addSliceRequest(
  input: { sliceKey: string; name: string; about: string; why: string },
  now = new Date()
): FarSliceRequest {
  return mutateFarSide((d) => {
    const slice = d.slices.find((s) => s.key === input.sliceKey);
    if (!slice) throw new FarSideError(`No slice ${input.sliceKey}.`, 404);
    if (slice.fluid) throw new FarSideError(`${input.sliceKey} is fluid: name it directly instead of asking.`);
    const open = d.requests.find((r) => r.status === 'open');
    if (open) throw new FarSideError(`A slice request is already open (${open.id}, ${open.sliceKey} → ${open.name}).`, 409);
    const name = clean(input.name, NAME_MAX), about = clean(input.about, ABOUT_MAX), why = clean(input.why, WHY_MAX);
    if (!name || !about || !why) throw new FarSideError('A slice request needs a name, an about line and a why.');
    const request: FarSliceRequest = {
      id: `fr_${randomBytes(4).toString('hex')}`, sliceKey: slice.key, name, about, why, at: now.toISOString(), status: 'open',
    };
    d.requests = [...d.requests, request].slice(-REQUESTS_KEPT);
    return { ...request };
  });
}

/**
 * He answers a slice request. Accepted, the slice takes the new name and about and stays his (not fluid), and every
 * task placed in it is ranked again.
 */
export function resolveSliceRequest(id: string, accept: boolean, now = new Date()): FarSliceRequest {
  return mutateFarSide((d) => {
    const request = d.requests.find((r) => r.id === id);
    if (!request) throw new FarSideError(`No slice request ${id}.`, 404);
    if (request.status !== 'open') throw new FarSideError(`Slice request ${id} was already ${request.status}.`, 409);
    if (accept) {
      const slice = d.slices.find((s) => s.key === request.sliceKey);
      if (!slice) throw new FarSideError(`The slice ${request.sliceKey} is gone.`, 409);
      slice.name = request.name;
      slice.about = request.about;
      slice.since = now.toISOString();
      slice.fluid = false;
      clearSlice(d, slice.key);
    }
    request.status = accept ? 'accepted' : 'declined';
    return { ...request };
  });
}

/** Pure: forgets the places, head entries and failure counts of tasks that are gone. Origins are kept. */
export function pruneFarSideData(d: FarSideFile, openTaskIds: Set<string>): number {
  let dropped = 0;
  for (const id of Object.keys(d.places)) if (!openTaskIds.has(id)) { delete d.places[id]; dropped += 1; }
  for (const id of Object.keys(d.rankFailures)) if (!openTaskIds.has(id)) delete d.rankFailures[id];
  d.head = d.head.filter((id) => openTaskIds.has(id));
  return dropped;
}

/** Forgets what belongs to tasks that no longer exist. Writes only when something changed. */
export function pruneFarSide(openTaskIds: Set<string>): number {
  const d = readFarSide();
  const stale = Object.keys(d.places).some((id) => !openTaskIds.has(id))
    || Object.keys(d.rankFailures).some((id) => !openTaskIds.has(id))
    || d.head.some((id) => !openTaskIds.has(id));
  if (!stale) return 0;
  return mutateFarSide((data) => pruneFarSideData(data, openTaskIds));
}
