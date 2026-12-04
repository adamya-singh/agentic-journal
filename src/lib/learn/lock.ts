// A lock file, so that several processes (a build's parallel runs each call the CLI in their own process, and the web
// server writes too) never read-modify-write a card's files at the same time and lose each other's changes.
//
// The lock is a file created exclusively (`wx`): whoever creates it holds it, everyone else retries with a short
// backoff. A lock older than LOCK_STALE_MS was left by a process that died holding it, and is broken. Every section
// held under it is short and synchronous (no PDF is drawn under it), so a live holder is never that old.
//
// Re-entrant within a process: a locked section may call another (changeCard inside saveItems).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PracticeError } from '../practice/error.ts';

/** How long a process waits for a lock before it gives up. */
export const LOCK_WAIT_MS = 30_000;
/** A lock older than this was left by a dead process: it is broken. */
export const LOCK_STALE_MS = 2 * 60_000;

const held = new Map<string, number>();
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const sleep = (ms: number) => { Atomics.wait(sleeper, 0, 0, Math.max(1, Math.round(ms))); };

/** A lock left by a dead process is moved aside and removed. True when the lock is gone (try again at once). */
function breakIfStale(file: string, staleMs: number): boolean {
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch { return true; }
  if (Date.now() - stat.mtimeMs <= staleMs) return false;
  const aside = `${file}.stale-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try { fs.renameSync(file, aside); } catch { return true; }      // someone else broke it first
  try {
    // Between the look and the move another process may have broken it and taken it afresh: put that one back.
    if (Date.now() - fs.statSync(aside).mtimeMs <= staleMs) { try { fs.linkSync(aside, file); } catch { /* taken again meanwhile */ } }
  } catch { /* gone */ }
  fs.rmSync(aside, { force: true });
  return true;
}

function acquire(file: string, waitMs: number, staleMs: number): string {
  const token = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  const deadline = Date.now() + waitMs;
  let pause = 5;
  for (;;) {
    try {
      fs.writeFileSync(file, token, { flag: 'wx' });
      return token;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    if (breakIfStale(file, staleMs)) continue;
    if (Date.now() >= deadline) {
      throw new PracticeError('The card is busy: another command has been changing it for too long. Run this command again in a minute.', 503);
    }
    sleep(pause * (0.5 + Math.random()));
    pause = Math.min(pause * 2, 100);
  }
}

function release(file: string, token: string) {
  try {
    // Only our own: a lock broken as stale and taken by another process is theirs.
    if (fs.readFileSync(file, 'utf8') === token) fs.unlinkSync(file);
  } catch { /* already gone */ }
}

export interface LockOptions { waitMs?: number; staleMs?: number }

/** Runs `fn` (synchronous) holding the lock `file`; its folder must exist. */
export function withFileLock<T>(file: string, fn: () => T, opts: LockOptions = {}): T {
  const depth = held.get(file) ?? 0;
  if (depth > 0) {
    held.set(file, depth + 1);
    try { return fn(); } finally { held.set(file, depth); }
  }
  const token = acquire(file, opts.waitMs ?? LOCK_WAIT_MS, opts.staleMs ?? LOCK_STALE_MS);
  held.set(file, 1);
  try {
    const out = fn();
    if (out instanceof Promise) throw new Error('withFileLock runs synchronous work only.');
    return out;
  } finally {
    held.delete(file);
    release(file, token);
  }
}
