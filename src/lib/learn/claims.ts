// Who is doing what in a build, so that several runs can work on one card at once. A parallel step (research, read,
// triage, source-items, topic-items, variations, solve, fix; steps.ts) comes in units: `begin` hands each run a unit nobody else holds and records a
// claim on it with a 35-minute lease (longer than a run's 30-minute hard timeout). A serial step's run holds a claim too (no unit), so that no second run is
// launched beside it. A claim is let go when the run's deliverable is recorded (the keys it holds are done), when
// the run hands off, when its step is over, or when its lease runs out.
//
// Runs launched but not begun yet are kept as `scheduled` for a few minutes, so that two handoffs a second apart do
// not both fill the same free places.
//
// The fix step was serial until December 2026: a run that began it then holds a fix claim with no unit. Such a claim
// holds every unit (no other run is handed any) until its run hands off or its lease runs out; begun again, its run
// is handed a unit of its own like any other.
//
// Kept beside card.json in the data dir (claims.json); a card without one has no claims. Every read-modify-write of
// it holds the card's lock (store.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { isParallel, openKeys, stepKind, stepOf, unitOf, unitsLeft, type Step } from './steps.ts';
import { learnDataDir } from './store.ts';
import type { LearnCard } from './types.ts';

/** Runs that work on one card at once, at most: OpenClaw runs 4 agents at once, and one is kept for his other crons. */
export const PARALLEL = 3;
/** A claim not let go this long after it was made is let go: its run died (a run is stopped after 30 minutes). */
export const LEASE_MS = 35 * 60_000;
/** A launched run that has not begun this long after its start time is not counted any more. */
export const SCHEDULED_MS = 5 * 60_000;

export interface Claim {
  runId: string;
  step: string;              // the step kind it was made in
  unit: string[];            // file paths, question ids or one topic id; empty for a serial step
  want?: number;             // topic-items: the topic's main items once this run's are in
  at: string;
  until: string;             // its lease
}
export interface Scheduled { runId: string; at: string; until: string }
export interface Claims { version: 1; claims: Claim[]; scheduled: Scheduled[] }

const claimsFile = (id: string) => path.join(learnDataDir(), id, 'claims.json');
const RUN_ID = /^r-[a-z0-9-]{1,40}$/;
export const isRunId = (run: unknown): run is string => typeof run === 'string' && RUN_ID.test(run);
/** A fix claim made while the fix step was serial (no unit): it holds the whole card. */
export const holdsAll = (c: Claim) => c.step === 'fix' && c.unit.length === 0;
export const newRunId = () => `r-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

/** The claims as stored; none when there is no file (or it cannot be read: claims only ever hold work back). */
export function readClaims(id: string): Claims {
  try {
    const raw = JSON.parse(fs.readFileSync(claimsFile(id), 'utf8')) as Partial<Claims>;
    return {
      version: 1,
      claims: Array.isArray(raw.claims) ? raw.claims.filter((c) => c && typeof c.runId === 'string' && Array.isArray(c.unit)) : [],
      scheduled: Array.isArray(raw.scheduled) ? raw.scheduled.filter((s) => s && typeof s.runId === 'string') : [],
    };
  } catch {
    return { version: 1, claims: [], scheduled: [] };
  }
}
export function writeClaims(id: string, claims: Claims) {
  if (claims.claims.length === 0 && claims.scheduled.length === 0 && !fs.existsSync(claimsFile(id))) return;
  writeJsonFileAtomic(claimsFile(id), claims);
}

/**
 * The claims that still hold: a lease not run out, made in the step the card is at now, on keys not done yet. Takes
 * the card as saved; call it under the card's lock.
 *
 * One exception: a card built before the models step existed meets it in the middle of a parallel step (topic-items,
 * say). The runs at work there keep their claims (on keys not done yet) until they hand off, so that the models run
 * starts when they are done and no unit is handed out twice when the step comes back. The same while the build waits
 * for his answer (`wait-answer`): every run at work keeps what it holds, so his answer launches no run beside them.
 * And between fix and solve: a fix run that rewrites its items sends them to be solved again while other fix runs
 * still work on theirs (and the step comes back to fix after), so each step's runs keep their claims in the other.
 */
export function settle(card: LearnCard, claims: Claims, now: Date): Claims {
  const t = now.toISOString();
  const kind = card.status === 'ready' ? 'ready' : stepKind(card);
  const opens = new Map<string, ReturnType<typeof openKeys>>();
  const openOf = (step: string) => {
    if (!isParallel(step)) return null;
    if (!opens.has(step)) opens.set(step, openKeys(card, step));
    return opens.get(step)!;
  };
  const kept = (c: Claim) => c.step === kind || kind === 'wait-answer' || (kind === 'models' && isParallel(c.step))
    || (kind === 'solve' && c.step === 'fix') || (kind === 'fix' && c.step === 'solve');
  const held = claims.claims
    .filter((c) => c.until > t && kept(c))
    .flatMap((c) => {
      // A serial fix claim holds the whole card as it is; any other claim of a parallel step, the keys not done yet.
      if (holdsAll(c)) return [c];
      const open = openOf(c.step);
      const left = open ? { ...c, unit: c.unit.filter((k) => open(k, c.want)) } : c;
      return !isParallel(c.step) || left.unit.length > 0 ? [left] : [];
    });
  return { version: 1, claims: held, scheduled: claims.scheduled.filter((s) => s.until > t) };
}

/** The keys the claims hold. */
export const heldKeys = (claims: Claims) => new Set(claims.claims.flatMap((c) => c.unit));
/** The keys held by claims, as an `allow` that leaves them out (none at all while a serial fix claim holds the card). */
export const notHeld = (claims: Claims) => {
  const held = heldKeys(claims);
  const all = claims.claims.some(holdsAll);
  return (key: string) => !all && !held.has(key);
};

/**
 * How many runs to launch now: in a parallel step, enough to fill PARALLEL with the units nobody holds (never more
 * runs than such units, counting runs launched and not begun); in a serial step one, only when nothing else holds a
 * claim or is about to begin; none while the build waits for his answer. `claims` settled.
 */
export function wanted(card: LearnCard, claims: Claims): number {
  if (card.status === 'ready') return 0;
  const kind = stepKind(card);
  if (kind === 'wait-answer') return 0;
  const live = claims.claims.length, scheduled = claims.scheduled.length;
  if (!isParallel(kind)) return live === 0 && scheduled === 0 ? 1 : 0;
  return Math.max(0, Math.min(PARALLEL - live - scheduled, unitsLeft(card, notHeld(claims)) - scheduled));
}

/** Runs launched now, counted as scheduled until they begin. */
export function schedule(claims: Claims, runIds: string[], now: Date, delayMs: number) {
  const until = new Date(now.getTime() + delayMs + SCHEDULED_MS).toISOString();
  claims.scheduled.push(...runIds.map((runId) => ({ runId, at: now.toISOString(), until })));
}

export interface Taken { step: Step; claim: Claim | null; parallel: { active: number; scheduled: number; max: number } }

/**
 * A run begins: it is no longer scheduled, and it gets the unit it already holds (a run that begins twice), or one
 * nobody holds, claimed for it; with every unit held, the step is `wait`. In a serial step it holds the step. The
 * step is picked, not prepared (nothing drawn). Call under the card's lock; writes claims.json.
 */
export function claimStep(card: LearnCard, runId: string, now: Date): Taken {
  const claims = settle(card, readClaims(card.id), now);
  claims.scheduled = claims.scheduled.filter((s) => s.runId !== runId);
  const kind = card.status === 'ready' ? 'ready' : stepKind(card);
  let step: Step;
  let claim: Claim | null = null;
  const until = new Date(now.getTime() + LEASE_MS).toISOString();
  if (kind === 'ready') {
    step = { kind: 'ready' };
  } else if (kind === 'wait-answer') {
    // Nothing to hold: the run hands off at once.
    step = stepOf(card);
  } else if (isParallel(kind)) {
    // A run begun again holds what it holds in this step. What it held in another (a fix run's items while the edited
    // ones were solved, a claim on the whole card from when the fix step was serial) makes way for a unit of this one.
    claims.claims = claims.claims.filter((c) => c.runId !== runId || (c.step === kind && !holdsAll(c)));
    const mine = claims.claims.find((c) => c.runId === runId);
    if (mine) {
      step = stepOf(card, false, (key) => mine.unit.includes(key));
      claim = mine;
    } else {
      step = stepOf(card, false, notHeld(claims));
      const unit = unitOf(step);
      if (unit) {
        claim = { runId, step: kind, unit: unit.unit, ...(unit.want !== undefined ? { want: unit.want } : {}), at: now.toISOString(), until };
        claims.claims.push(claim);
      }
    }
  } else {
    step = stepOf(card);
    claim = claims.claims.find((c) => c.runId === runId && c.step === kind) ?? null;
    if (!claim) {
      claim = { runId, step: kind, unit: [], at: now.toISOString(), until };
      claims.claims.push(claim);
    }
  }
  writeClaims(card.id, claims);
  return { step, claim, parallel: { active: claims.claims.length, scheduled: claims.scheduled.length, max: PARALLEL } };
}

/** Lets go of what a run holds (it hands off). */
export const releaseRun = (claims: Claims, runId: string): Claims => ({ ...claims, claims: claims.claims.filter((c) => c.runId !== runId) });

/** Settles the card's claims and writes them when that let any go: after a deliverable is recorded. Call under the lock. */
export function settleSaved(card: LearnCard, now = new Date()): Claims {
  const before = readClaims(card.id);
  const after = settle(card, before, now);
  if (JSON.stringify(after) !== JSON.stringify(before)) writeClaims(card.id, after);
  return after;
}
