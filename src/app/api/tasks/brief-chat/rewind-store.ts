// Snapshots of a task's workspace for rewinding its chats (lib/chat-rewind.ts), in the Journal's own data folder:
// tasks/chat-rewind/<workspace>/ holds a git object store of the card's files (objects.git, its index beside it),
// and snaps.json, what each snapshot kept besides the files (the Work tab's blocks, the added pages, what was filled
// in on each page). git is only ever run here with an explicit --git-dir and --work-tree and no shell; it reads the
// files in OpenClaw's workspace folder and writes nothing there. Putting a file back writes only a path that is
// really inside that folder, with no link anywhere along it.
//
// Which files: a learning card's whole folder (learn/<id>/), and every file a `file` block of the work names.
// A file over SNAPSHOT_FILE_MAX_BYTES, or one the Journal could not write back, is not kept: it is listed instead,
// so the card can say it is not covered when it changed. Snapshots older than SNAPSHOT_KEEP_DAYS, and those of
// chats that are gone, are dropped when the next one is taken; their files leave the store at most once a day.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { workspaceRoot } from '@/lib/openclaw-workspace';
import { nextWorkRecord, workHash } from '@/lib/hook-work';
import type { WorkBlock } from '@/lib/shapes/work';
import { parseProgress } from '@/lib/task-progress';
import { cardIdOf } from '@/lib/learn/track';
import {
  restoredBlocks, restoredTabs, SNAPSHOT_FILE_MAX_BYTES, SNAPSHOT_FILES_MAX, SNAPSHOT_KEEP_DAYS, stateItems,
  type Point, type SkippedFile, type Snap, type SnapKind, type SnapState,
} from '@/lib/chat-rewind';
import { loadTaskBrief, readableRef } from '../brief/build';
import { readPageStates, writePageState } from '../files/state/store';
import { mutateHookWorkRecords } from '../hook-work/store';
import { changePastedTabs, readPastedTabs } from '../workspace-tabs/store';
import { loadWorkspace } from '../workspace/load';

const DAY_MS = 24 * 60 * 60_000;
const GIT_TIMEOUT_MS = 120_000;
const BLOB_MAX = SNAPSHOT_FILE_MAX_BYTES + 1024;

/** The folder of one workspace's snapshots. The id is made safe for a folder name and kept apart by a hash. */
export function rewindStoreDir(workspaceId: string): string {
  const safe = workspaceId.replace(/[^a-zA-Z0-9-]+/g, '_').slice(0, 80);
  const hash = createHash('sha1').update(workspaceId).digest('hex').slice(0, 8);
  return path.join(tasksDataDir(), 'chat-rewind', `${safe}-${hash}`);
}

interface SnapsFile { snaps: Snap[]; prunedAt?: string }

const snapsPath = (workspaceId: string) => path.join(rewindStoreDir(workspaceId), 'snaps.json');

export function readSnaps(workspaceId: string): Snap[] {
  try {
    const raw = JSON.parse(fs.readFileSync(snapsPath(workspaceId), 'utf-8')) as Partial<SnapsFile>;
    return Array.isArray(raw.snaps) ? raw.snaps : [];
  } catch {
    return [];
  }
}

function readSnapsFile(workspaceId: string): SnapsFile {
  try {
    const raw = JSON.parse(fs.readFileSync(snapsPath(workspaceId), 'utf-8')) as Partial<SnapsFile>;
    return { snaps: Array.isArray(raw.snaps) ? raw.snaps : [], ...(typeof raw.prunedAt === 'string' ? { prunedAt: raw.prunedAt } : {}) };
  } catch {
    return { snaps: [] };
  }
}

function writeSnapsFile(workspaceId: string, file: SnapsFile): void {
  writeJsonFileAtomic(snapsPath(workspaceId), { _comment: 'Snapshots of this workspace for rewinding its chats: when each was taken and what it kept besides the files (lib/chat-rewind.ts).', ...file });
}

// ---- git, with no shell.

class GitError extends Error {}

function git(workspaceId: string, args: string[], input?: Buffer | string, bare = false): Promise<Buffer> {
  const dir = rewindStoreDir(workspaceId);
  const full = [
    ...(bare ? [] : ['--git-dir', path.join(dir, 'objects.git'), '--work-tree', fs.realpathSync(workspaceRoot())]),
    '-c', 'core.looseCompression=0', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false',
    '-c', 'core.symlinks=true', '-c', 'gc.auto=0', '-c', 'core.quotePath=false',
    ...args,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('git', full, {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: dir,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: dir, GIT_INDEX_FILE: path.join(dir, 'index'), GIT_LITERAL_PATHSPECS: '1',
        GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C',
      } as unknown as NodeJS.ProcessEnv,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => child.kill('SIGKILL'), GIT_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => { size += chunk.length; if (size > BLOB_MAX * 4) child.kill('SIGKILL'); else out.push(chunk); });
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new GitError(`git ${args[0]} failed (${code}): ${Buffer.concat(err).toString().trim().split('\n')[0] ?? ''}`));
    });
    child.stdin.on('error', () => { /* git closed its input early; the exit code says what happened */ });
    child.stdin.end(input ?? '');
  });
}

function ensureStore(workspaceId: string): Promise<unknown> {
  const dir = rewindStoreDir(workspaceId);
  if (fs.existsSync(path.join(dir, 'objects.git', 'HEAD'))) return Promise.resolve();
  fs.mkdirSync(dir, { recursive: true });
  return git(workspaceId, ['init', '-q', '--bare', path.join(dir, 'objects.git')], undefined, true);
}

// ---- Paths: inside the workspace folder, with no link along the way.

/** The path inside the workspace folder (as git names it, with "/") that `asked` is, or null when it is not one. */
export function safeRel(asked: string): string | null {
  if (!asked || asked.includes('\0')) return null;
  let root: string;
  try { root = fs.realpathSync(workspaceRoot()); } catch { return null; }
  const abs = path.resolve(root, asked);
  if (!abs.startsWith(root + path.sep)) return null;
  const rel = path.relative(root, abs);
  const parts = rel.split(path.sep);
  if (parts.some((part) => part === '..' || part === '' || part === '.git')) return null;
  // Every folder that is there on the way must be a real folder, not a link to one.
  let at = root;
  for (const part of parts.slice(0, -1)) {
    at = path.join(at, part);
    try { if (!fs.lstatSync(at).isDirectory()) return null; } catch { break; }
  }
  try { if (fs.lstatSync(abs).isSymbolicLink()) return null; } catch { /* not there yet: fine to make */ }
  return parts.join('/');
}

const absOf = (rel: string) => path.join(fs.realpathSync(workspaceRoot()), ...rel.split('/'));

function writable(abs: string): boolean {
  try { fs.accessSync(abs, fs.constants.W_OK); fs.accessSync(path.dirname(abs), fs.constants.W_OK); return true; } catch { return false; }
}

/** The files a snapshot of this workspace keeps, and the ones it leaves out (with why). */
export function coveredFiles(workspaceId: string, blocks: WorkBlock[]): { files: string[]; skipped: SkippedFile[] } {
  const files = new Set<string>();
  const skipped = new Map<string, SkippedFile>();
  const take = (rel: string, stat: fs.Stats, abs: string) => {
    if (files.has(rel) || skipped.has(rel)) return;
    const mtime = Math.round(stat.mtimeMs);
    if (stat.size > SNAPSHOT_FILE_MAX_BYTES) skipped.set(rel, { path: rel, size: stat.size, mtime, why: 'big' });
    else if (!writable(abs)) skipped.set(rel, { path: rel, size: stat.size, mtime, why: 'locked' });
    else if (files.size >= SNAPSHOT_FILES_MAX) skipped.set(rel, { path: rel, size: stat.size, mtime, why: 'many' });
    else files.add(rel);
  };
  const card = cardIdOf(workspaceId);
  const folder = card ? safeRel(path.join('learn', card)) : null;
  if (folder) {
    const walk = (rel: string) => {
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(absOf(rel), { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const child = `${rel}/${entry.name}`;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) { if (entry.name !== '.git') walk(child); continue; }
        if (!entry.isFile()) continue;
        try { const abs = absOf(child); take(child, fs.lstatSync(abs), abs); } catch { /* gone meanwhile */ }
      }
    };
    walk(folder);
  }
  for (const block of blocks) {
    if (block.kind !== 'file') continue;
    const rel = safeRel(block.path.startsWith('~/') ? path.join(process.env.HOME ?? '', block.path.slice(2)) : block.path);
    if (!rel) continue;
    try { const abs = absOf(rel); const stat = fs.lstatSync(abs); if (stat.isFile()) take(rel, stat, abs); } catch { /* not there now */ }
  }
  return { files: [...files].sort(), skipped: [...skipped.values()].sort((a, b) => a.path.localeCompare(b.path)) };
}

/** The workspace as it stands, besides its files; null when nothing has the id. */
export function workspaceState(workspaceId: string): SnapState | null {
  const loaded = loadWorkspace(workspaceId);
  if (!loaded) return null;
  const pages: SnapState['pages'] = {};
  for (const [block, record] of Object.entries(readPageStates(workspaceId))) pages[block] = { value: record.value, by: record.by, at: record.at };
  const notes = (readableRef(workspaceId)?.task as { notesMarkdown?: string } | undefined)?.notesMarkdown;
  return { blocks: loaded.work?.blocks ?? [], tabs: readPastedTabs(workspaceId), pages, progress: parseProgress(notes).log.length };
}

/** Puts the files into the store as they are now: the tree that holds them. Unchanged files are not read again. */
async function treeNow(workspaceId: string, files: string[]): Promise<string> {
  const listed = (await git(workspaceId, ['ls-files', '-z'])).toString().split('\0').filter(Boolean);
  const keep = new Set(files);
  const gone = listed.filter((rel) => !keep.has(rel));
  if (gone.length) await git(workspaceId, ['update-index', '--force-remove', '-z', '--stdin'], `${gone.join('\0')}\0`);
  if (files.length) await git(workspaceId, ['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], `${files.join('\0')}\0`);
  return (await git(workspaceId, ['write-tree'])).toString().trim();
}

/** Every file a tree holds, by path: its blob id. */
const treeCache = new Map<string, Map<string, { oid: string; mode: string }>>();
export async function treeFiles(workspaceId: string, tree: string | null): Promise<Map<string, { oid: string; mode: string }>> {
  if (!tree) return new Map();
  const cached = treeCache.get(tree);
  if (cached) return cached;
  const out = new Map<string, { oid: string; mode: string }>();
  for (const line of (await git(workspaceId, ['ls-tree', '-r', '-z', '--full-tree', tree])).toString().split('\0')) {
    const m = /^(\d+) blob ([0-9a-f]+)\t(.+)$/.exec(line);
    if (m) out.set(m[3], { oid: m[2], mode: m[1] });
  }
  if (treeCache.size > 200) treeCache.clear();
  treeCache.set(tree, out);
  return out;
}

const oids = (files: Map<string, { oid: string }>) => new Map([...files].map(([p, f]) => [p, f.oid]));

// ---- One thing at a time per workspace.

const shared = globalThis as typeof globalThis & { __chatRewindLines?: Map<string, Promise<unknown>> };
const lines = (shared.__chatRewindLines ??= new Map());

export function inLine<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
  const before = lines.get(workspaceId) ?? Promise.resolve();
  const run = before.catch(() => {}).then(fn);
  lines.set(workspaceId, run.catch(() => {}));
  return run;
}

const newId = () => `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;

/** Looks at the workspace now: its state and its files, put into the store (no snapshot is recorded). */
export async function lookNow(workspaceId: string): Promise<{ state: SnapState; tree: string; skipped: SkippedFile[] } | null> {
  const state = workspaceState(workspaceId);
  if (!state) return null;
  await ensureStore(workspaceId);
  const { files, skipped } = coveredFiles(workspaceId, state.blocks);
  return { state, tree: await treeNow(workspaceId, files), skipped };
}

/**
 * Takes one snapshot and records it. Not in line on its own: callers hold the workspace's line (takeSnapshot).
 * Null when the workspace is not there.
 */
async function snapshot(workspaceId: string, input: { threadId: string; kind: SnapKind; turn: string; now?: Date; liveThreads?: string[] }): Promise<Snap | null> {
  const looked = await lookNow(workspaceId);
  if (!looked) return null;
  const at = (input.now ?? new Date()).toISOString();
  const snap: Snap = { id: newId(), threadId: input.threadId, kind: input.kind, turn: input.turn, at, tree: looked.tree, skipped: looked.skipped, state: looked.state };
  await git(workspaceId, ['update-ref', `refs/snaps/${snap.id}`, looked.tree]);
  const file = readSnapsFile(workspaceId);
  file.snaps.push(snap);
  await prune(workspaceId, file, input.now ?? new Date(), input.liveThreads);
  writeSnapsFile(workspaceId, file);
  return snap;
}

/** Takes a snapshot of the workspace now, in line with anything else done to its snapshots. */
export function takeSnapshot(workspaceId: string, input: { threadId: string; kind: SnapKind; turn: string; now?: Date; liveThreads?: string[] }): Promise<Snap | null> {
  return inLine(workspaceId, () => snapshot(workspaceId, input));
}

/**
 * Drops snapshots past their days and those of chats that are gone (when the live ones are named); their files
 * leave the store at most once a day (the files a kept snapshot holds stay).
 */
async function prune(workspaceId: string, file: SnapsFile, now: Date, liveThreads?: string[]): Promise<void> {
  const oldest = now.getTime() - SNAPSHOT_KEEP_DAYS * DAY_MS;
  const live = liveThreads ? new Set(liveThreads) : null;
  const dropped = file.snaps.filter((s) => Date.parse(s.at) < oldest || (live !== null && !live.has(s.threadId)));
  if (dropped.length === 0) return;
  file.snaps = file.snaps.filter((s) => !dropped.includes(s));
  for (const s of dropped) await git(workspaceId, ['update-ref', '-d', `refs/snaps/${s.id}`]).catch(() => {});
  if (!file.prunedAt || now.getTime() - Date.parse(file.prunedAt) > DAY_MS) {
    await git(workspaceId, ['prune', '--expire=now']).catch(() => {});
    file.prunedAt = now.toISOString();
  }
}

/** Forgets one chat's snapshots (the chat was deleted). */
export function dropThreadSnaps(workspaceId: string, threadId: string): Promise<void> {
  return inLine(workspaceId, async () => {
    const file = readSnapsFile(workspaceId);
    if (!file.snaps.some((s) => s.threadId === threadId)) return;
    const live = [...new Set(file.snaps.map((s) => s.threadId))].filter((id) => id !== threadId);
    await prune(workspaceId, file, new Date(), live);
    writeSnapsFile(workspaceId, file);
  });
}

/** The points from a snapshot to now, oldest first, each with what every item held. */
export async function pointsSince(workspaceId: string, anchor: Snap, now: { state: SnapState; tree: string }): Promise<Point[]> {
  const after = readSnaps(workspaceId).filter((s) => s.at >= anchor.at && s.id !== anchor.id).sort((a, b) => a.at.localeCompare(b.at));
  const points: Point[] = [];
  for (const s of [anchor, ...after]) points.push({ at: s.at, threadId: s.threadId, kind: s.kind, turn: s.turn, items: stateItems(s.state, oids(await treeFiles(workspaceId, s.tree))) });
  points.push({ at: new Date().toISOString(), threadId: '', kind: 'now', turn: '', items: stateItems(now.state, oids(await treeFiles(workspaceId, now.tree))) });
  return points;
}

// ---- Putting things back.

/** Writes a file inside the workspace folder, making its folders; refuses any path with a link on it. */
function writeFileSafely(rel: string, data: Buffer, mode: string): void {
  if (safeRel(rel) !== rel) throw new Error(`refused to write ${rel}`);
  const root = fs.realpathSync(workspaceRoot());
  const parts = rel.split('/');
  let at = root;
  for (const part of parts.slice(0, -1)) {
    at = path.join(at, part);
    if (!fs.existsSync(at)) fs.mkdirSync(at);
    if (!fs.lstatSync(at).isDirectory()) throw new Error(`refused to write ${rel}`);
  }
  const abs = path.join(root, ...parts);
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.rewind-${randomBytes(4).toString('hex')}`);
  let fileMode = mode === '100755' ? 0o755 : 0o644;
  try { fileMode = fs.statSync(abs).mode & 0o777; } catch { /* a new file */ }
  fs.writeFileSync(tmp, data, { mode: fileMode });
  fs.renameSync(tmp, abs);
}

function removeFileSafely(rel: string): void {
  if (safeRel(rel) !== rel) throw new Error(`refused to remove ${rel}`);
  const abs = absOf(rel);
  try { if (fs.lstatSync(abs).isFile()) fs.unlinkSync(abs); } catch { /* already gone */ }
}

/**
 * Puts the chosen items of the workspace back to how a snapshot had them: the Work tab's blocks, the added pages,
 * what was filled in on pages, and files. Everything else stays as it is now. Not in line on its own.
 */
async function putBack(workspaceId: string, to: Snap, keys: readonly string[]): Promise<void> {
  const now = workspaceState(workspaceId);
  if (!now) throw new Error('The workspace is not there any more.');
  // The Work tab.
  if (keys.some((k) => k.startsWith('block:'))) {
    const blocks = restoredBlocks(now.blocks, to.state.blocks, keys);
    if (JSON.stringify(blocks) !== JSON.stringify(now.blocks)) {
      const briefWork = loadTaskBrief(workspaceId)?.hook?.work ?? null;
      mutateHookWorkRecords((records) => {
        records[workspaceId] = nextWorkRecord(records[workspaceId], { taskId: workspaceId, blocks, baseHash: briefWork ? workHash(briefWork.blocks) : null, by: 'you' }, new Date());
      });
    }
  }
  // The added pages.
  const tabs = restoredTabs(now.tabs, to.state.tabs, keys);
  for (const url of now.tabs) if (!tabs.includes(url)) changePastedTabs(workspaceId, 'remove', url);
  for (const url of tabs) if (!now.tabs.includes(url)) changePastedTabs(workspaceId, 'add', url);
  // What was filled in on pages.
  for (const key of keys) {
    if (!key.startsWith('page:')) continue;
    const block = key.slice(5);
    const was = to.state.pages[block]?.value ?? null;
    if (JSON.stringify(was) !== JSON.stringify(now.pages[block]?.value ?? null)) writePageState(workspaceId, block, was, 'you');
  }
  // Files.
  const fileKeys = keys.filter((k) => k.startsWith('file:')).map((k) => k.slice(5));
  if (fileKeys.length) {
    const then = await treeFiles(workspaceId, to.tree);
    for (const rel of fileKeys) {
      const kept = then.get(rel);
      if (kept) writeFileSafely(rel, await git(workspaceId, ['cat-file', 'blob', kept.oid]), kept.mode);
      else removeFileSafely(rel);
    }
  }
}

/**
 * Puts the chosen items back to a snapshot, as one undoable step: a snapshot before (kind restore) and after
 * (restored), both under `rewindId`. Answers the snapshot from before, which Undo puts back.
 */
export function restoreItems(workspaceId: string, input: { threadId: string; rewindId: string; to: Snap; keys: readonly string[] }): Promise<Snap> {
  return inLine(workspaceId, async () => {
    const before = await snapshot(workspaceId, { threadId: input.threadId, kind: 'restore', turn: input.rewindId });
    if (!before) throw new Error('The workspace is not there any more.');
    try {
      await putBack(workspaceId, input.to, input.keys);
    } finally {
      await snapshot(workspaceId, { threadId: input.threadId, kind: 'restored', turn: input.rewindId }).catch(() => null);
    }
    return before;
  });
}

/** The snapshot with this id. */
export const findSnap = (workspaceId: string, id: string) => readSnaps(workspaceId).find((s) => s.id === id) ?? null;

/** Disk the store takes, in bytes (for the numbers in a report). */
export function storeBytes(workspaceId: string): number {
  let total = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p); else if (entry.isFile()) total += fs.statSync(p).size;
    }
  };
  try { walk(rewindStoreDir(workspaceId)); } catch { /* none yet */ }
  return total;
}
