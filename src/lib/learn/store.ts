// Learning cards on disk: learn/<id>/card.json under the backend data dir (the LearnCard), with his practice record
// beside it in learn/<id>/record.json (a PracticeStore, written by lib/practice as for LeetCode). His material and
// OpenClaw's working files are in OpenClaw's workspace at learn/<id>/, so a workspace's file tabs can show them.
//
// Synchronous like the practice store: a read-modify-write here runs to completion before another request starts.
// OpenClaw writes through the CLI (scripts/learn.ts) in its own process, several runs of a build at once, so every
// read-modify-write of a card's files (card.json, reading.json, claims.json) holds the card's lock (withCardLock).
import fs from 'node:fs';
import path from 'node:path';
import { backendDataDir, writeJsonFileAtomic } from '../backend-data.ts';
import { workspaceRoot } from '../openclaw-workspace.ts';
import { PracticeError } from '../practice/error.ts';
import { withFileLock, type LockOptions } from './lock.ts';
import type { LearnAsk, LearnCard } from './types.ts';

export { PracticeError as LearnError };

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ID_MAX = 40;
export const isCardId = (id: unknown): id is string => typeof id === 'string' && id.length <= ID_MAX && ID.test(id);

/** Where every card's folder is. */
export const learnDataDir = () => path.join(backendDataDir(), 'learn');
export const cardFile = (id: string) => path.join(learnDataDir(), id, 'card.json');
/** His record of a card, as a practice track names its file (relative to the backend data dir). */
export const recordPath = (id: string) => `learn/${id}/record.json`;
/** The card's folder in OpenClaw's workspace: his material (sources/) and OpenClaw's working files (work/). */
export const cardFolder = (id: string) => path.join(workspaceRoot(), 'learn', id);
/** A path the card names (relative to its folder) is a file there. */
export function fileInCard(id: string, rel: string): boolean {
  const folder = path.resolve(cardFolder(id));
  const abs = path.resolve(folder, rel);
  if (!abs.startsWith(folder + path.sep)) return false;
  try { return fs.statSync(abs).isFile(); } catch { return false; }
}

/** A card, or null when there is none with this id. */
export function readCard(id: string): LearnCard | null {
  if (!isCardId(id)) return null;
  try {
    return JSON.parse(fs.readFileSync(cardFile(id), 'utf8')) as LearnCard;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new PracticeError(`The learning card "${id}" could not be read. Check learn/${id}/card.json.`, 500);
  }
}
/** A card that has to be there: refused with a sentence when it is not (or is archived, unless `archivedToo`). */
export function cardOrRefuse(id: string, archivedToo = false): LearnCard {
  const card = readCard(id);
  if (!card || (card.archived && !archivedToo)) {
    throw new PracticeError(isCardId(id) ? `There is no learning card "${id}".` : `"${id}" is not a card id: ${ID_MAX} characters at most, lowercase words and digits joined by hyphens.`, 404);
  }
  return card;
}
export function writeCard(card: LearnCard, now = new Date()): LearnCard {
  card.updatedAt = now.toISOString();
  writeJsonFileAtomic(cardFile(card.id), card);
  return card;
}
/**
 * Runs `fn` (synchronous) holding the card's lock (learn/<id>/.lock): no other process reads-modifies-writes the
 * card's files meanwhile. Refused, as cardOrRefuse refuses, for a card that is not there.
 */
export function withCardLock<T>(id: string, fn: () => T, opts?: LockOptions): T {
  if (!isCardId(id) || !fs.existsSync(cardFile(id))) cardOrRefuse(id);
  return withFileLock(path.join(learnDataDir(), id, '.lock'), fn, opts);
}

/** Changes one card: read, change, write, under its lock. */
export function changeCard(id: string, change: (card: LearnCard) => void, now = new Date()): LearnCard {
  return withCardLock(id, () => {
    const card = cardOrRefuse(id);
    change(card);
    return writeCard(card, now);
  });
}

/** Every card, archived ones too, newest request first. A folder whose card cannot be read is passed over. */
export function listCards(): LearnCard[] {
  let names: string[];
  try { names = fs.readdirSync(learnDataDir()); } catch { return []; }
  const cards: LearnCard[] = [];
  for (const name of names) {
    try {
      const card = readCard(name);
      if (card) cards.push(card);
    } catch (e) {
      console.error(`learning card ${name}:`, e);
    }
  }
  return cards.sort((a, b) => b.request.at.localeCompare(a.request.at) || a.id.localeCompare(b.id));
}

// ---- A new card from what he typed.

/** Words that say nothing about what is to be learnt, left out of a card's id. */
const FILLER = new Set(('a an and are as at be by can could do for from get got have help i id im in into is it its me my need of on or our ' +
  'please prep prepare preparing ready so some study studying teach that the this to up want wanna we with would you your learn ' +
  'about make card practice practise').split(' '));

/** A card id from what he typed: its first few meaningful words, made unique among `taken`. */
export function cardIdFor(prompt: string, taken: (id: string) => boolean): string {
  const all = prompt.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) ?? [];
  const meaningful = all.filter((w) => !FILLER.has(w));
  const chosen = (meaningful.length > 0 ? meaningful : all).slice(0, 4);
  let base = '';
  for (const w of chosen) {
    const next = base ? `${base}-${w}` : w;
    if (next.length > ID_MAX - 3) break;
    base = next;
  }
  base ||= (chosen[0] ?? 'card').slice(0, ID_MAX - 3) || 'card';
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
}

/** What a card is called until OpenClaw names it: the first words of his request, about 60 characters. */
export function provisionalName(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (clean.length <= 60) return clean;
  const cut = clean.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

export const PROMPT_MIN = 3;
export const PROMPT_MAX = 2000;

/**
 * Makes the card for a request: status `requested`, nothing in it yet. Does not launch the build (see requests.ts).
 * `intake`: its first step is intake (a request from the page); without it the card starts at gather, as cards did
 * before intake existed.
 */
export function createCard(prompt: string, now = new Date(), opts: { intake?: boolean } = {}): LearnCard {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (text.length < PROMPT_MIN || text.length > PROMPT_MAX) throw new PracticeError(`Say what you want to learn in ${PROMPT_MIN} to ${PROMPT_MAX} characters.`);
  const id = cardIdFor(text, (candidate) => fs.existsSync(path.join(learnDataDir(), candidate)));
  const at = now.toISOString();
  const card: LearnCard = {
    version: 1, id, name: provisionalName(text), goal: '', deadline: null, request: { prompt: text, at },
    status: 'requested', progress: [], error: null, archived: false, basis: '', tiers: [], topics: [], items: [], sources: [],
    ...(opts.intake ? { intake: null } : {}),
    createdAt: at, updatedAt: at,
  };
  return writeCard(card, now);
}

/** Off the page, kept on disk. */
export const archiveCard = (id: string, now = new Date()) => changeCard(id, (card) => { card.archived = true; }, now);

// ---- Staleness: a build nobody has heard from.

/** Nothing heard from a build for this long and it is offered to be continued. */
export const STALE_MS = 40 * 60_000;
/** When the build was last heard from: the request, or OpenClaw's last progress note, whichever is newer. */
export function lastHeard(card: LearnCard): string {
  const note = card.progress.at(-1)?.at ?? '';
  return note > card.request.at ? note : card.request.at;
}
/**
 * A reopened card (`learn reopen`) counts as stale at once, until a run begins: the page offers to continue it. A
 * card waiting for his answer to a blocking question is not stale: it waits for him, not for OpenClaw.
 */
export const isStale = (card: LearnCard, now = new Date()) =>
  (card.status === 'requested' || card.status === 'building') && blockingAsks(card).length === 0 && (!!card.reopened || now.getTime() - Date.parse(lastHeard(card)) > STALE_MS);

// ---- Questions to him (asks.ts writes them).

/** The questions he has not answered, oldest first. */
export const openAsks = (card: LearnCard): LearnAsk[] => (card.asks ?? []).filter((a) => a.answer === undefined);
/** The unanswered questions the build waits on. */
export const blockingAsks = (card: LearnCard): LearnAsk[] => openAsks(card).filter((a) => a.blocking);
