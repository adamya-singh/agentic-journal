// Rewinding a chat in a task's workspace to before one of his messages: the chat (OpenClaw's own sessions.rewind,
// undone with sessions.branches.switch) and, if he wants, the workspace as it was when he sent that message.
// The workspace is kept as snapshots, one when each message is sent (before OpenClaw's turn can write) and one when
// its turn ends, so a change is known to be this chat's when it happened while this chat's turn was out and no other
// chat's was. Anything else that changed since (by him, by another chat, by anything outside) is listed and kept
// unless he says to put it back.
// Pure: no filesystem, so the store, the route, the page and the tests share it.
import type { WorkBlock } from '@/lib/shapes/work';

/** Files bigger than this are not kept in a snapshot: the card says so when one of them changed. */
export const SNAPSHOT_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** Snapshots older than this are dropped; a message older than this offers the chat only. */
export const SNAPSHOT_KEEP_DAYS = 30;
/** At most this many files of a card's folder are kept in one snapshot; past it the rest are listed as not covered. */
export const SNAPSHOT_FILES_MAX = 20_000;

/** What a snapshot keeps of the workspace besides its files. */
export interface SnapState {
  blocks: WorkBlock[];                                    // the Work tab's blocks as the page shows them
  tabs: string[];                                         // the web pages added to the workspace
  pages: Record<string, { value: unknown; by: string; at: string }>;   // what was filled in on each page, by block id
  progress: number;                                       // how many lines the task's Progress log had
}

/** A file that was not kept: too big, or not one the Journal may write back. */
export interface SkippedFile { path: string; size: number; mtime: number; why: 'big' | 'locked' | 'many' }

export type SnapKind = 'send' | 'after' | 'restore' | 'restored';

export interface Snap {
  id: string;
  threadId: string;
  kind: SnapKind;
  /** send/after: the turn (the moment his message was sent). restore/restored: the rewind's id. */
  turn: string;
  at: string;                                             // ISO, when it was taken
  tree: string | null;                                    // the files, as a git tree in the card's object store
  skipped: SkippedFile[];
  state: SnapState;
}

/** One point on the way from the message to now: what each item was (a signature, or absent). */
export interface Point {
  at: string;
  threadId: string;
  kind: SnapKind | 'now';
  turn: string;
  items: Map<string, string>;
}

export type ItemKind = 'block' | 'tab' | 'page' | 'file';
export type ChangeOwner = 'chat' | 'you' | 'outside';

/** One thing that would change, as the card lists it. */
export interface RewindItem {
  key: string;                    // what restoring it puts back (an entry may cover a tab and its file together)
  keys: string[];
  kind: ItemKind;
  name: string;
  change: 'out' | 'back' | 'changed';
  owner: ChangeOwner;
  why?: string;                   // for a change not by this chat: who changed it, and when
}

export interface WorkspacePlan {
  items: RewindItem[];
  notCovered: string[];           // files that changed but were not in the snapshot (too big, or not writable)
}

const stable = (value: unknown): string => JSON.stringify(value, (_key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

/** The items of a workspace: each block, added page, page's state and kept file, with a signature of what it holds. */
export function stateItems(state: SnapState, files: Map<string, string>): Map<string, string> {
  const items = new Map<string, string>();
  state.blocks.forEach((block, index) => items.set(`block:${block.id}`, `${index}:${stable(block)}`));
  for (const url of state.tabs) items.set(`tab:${url}`, '1');
  for (const [block, page] of Object.entries(state.pages)) if (page.value !== null && page.value !== undefined) items.set(`page:${block}`, stable(page.value));
  for (const [file, oid] of files) items.set(`file:${file}`, oid);
  return items;
}

/** A block's place in a signature is its order: a block that only moved is not a change worth listing. */
const content = (sig: string | undefined, key: string) => (sig !== undefined && key.startsWith('block:') ? sig.slice(sig.indexOf(':') + 1) : sig);

const fileName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const rest = `${u.pathname}${u.search}`.replace(/\/$/, '');
    const text = `${u.host.replace(/^www\./, '')}${rest}`;
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  } catch { return url; }
}

function blockName(block: WorkBlock): string {
  if (block.kind === 'file') return block.label || fileName(block.path);
  if (block.kind === 'reading') return block.title;
  if (block.kind === 'letter') return block.subject ? `Letter: ${block.subject}` : 'Letter';
  if (block.kind === 'choices') return block.prompt.length > 50 ? `${block.prompt.slice(0, 49)}…` : block.prompt;
  return ('label' in block && block.label) ? block.label : `${block.kind[0].toUpperCase()}${block.kind.slice(1)} (${block.id})`;
}

/** What an item is called on the card, from whichever side has it. */
export function itemName(key: string, then: SnapState, now: SnapState): string {
  const [kind, ...rest] = key.split(':');
  const id = rest.join(':');
  const blocks = [...now.blocks, ...then.blocks];
  if (kind === 'block') { const block = blocks.find((b) => b.id === id); return block ? blockName(block) : id; }
  if (kind === 'tab') return shortUrl(id);
  if (kind === 'page') { const block = blocks.find((b) => b.id === id); return `your answers on ${block ? blockName(block) : id}`; }
  const owner = blocks.find((b) => b.kind === 'file' && b.path === id);
  return owner ? blockName(owner) : fileName(id);
}

/** "Dec 12, 9:12 PM" in his time. */
export function shortWhen(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const opts = timeZone ? { timeZone } : {};
  return `${d.toLocaleDateString('en-US', { ...opts, month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString('en-US', { ...opts, hour: 'numeric', minute: '2-digit' })}`;
}

interface Span { threadId: string; from: number; to: number }

/**
 * When each chat had a turn out (send → after), and when a rewind was restoring (restore → restored). A turn whose
 * end was never kept (the server stopped) runs to that chat's next point.
 */
export function turnSpans(points: Point[]): Span[] {
  const spans: Span[] = [];
  points.forEach((p, i) => {
    if (p.kind !== 'send' && p.kind !== 'restore') return;
    const end = p.kind === 'send' ? 'after' : 'restored';
    const close = points.slice(i + 1).find((q) => q.threadId === p.threadId && ((q.kind === end && q.turn === p.turn) || q.kind === 'send' || q.kind === 'restore'));
    const last = points[points.length - 1];
    spans.push({ threadId: p.threadId, from: Date.parse(p.at), to: Date.parse((close ?? last).at) });
  });
  return spans;
}

/**
 * Whose change it was that happened between two points: the chat whose turn was out over the whole interval when
 * it was the only one; else nobody this card can name (him, another chat, a job, anything outside).
 */
function ownerOf(a: Point, b: Point, spans: Span[]): string | null {
  const from = Date.parse(a.at), to = Date.parse(b.at);
  const out = spans.filter((s) => s.from <= from && s.to >= to).map((s) => s.threadId);
  const overlapping = new Set(spans.filter((s) => s.from < to && s.to > from).map((s) => s.threadId));
  return out.length > 0 && overlapping.size === 1 && overlapping.has(out[0]) ? out[0] : null;
}

/**
 * What putting the workspace back to the first point (the snapshot taken when his message was sent) would change,
 * each item marked as this chat's change or not. `points` runs from that snapshot to now, oldest first; `then` and
 * `now` are the states at either end, for names; `pagesByYou` names the pages whose latest state he saved himself.
 */
export function planWorkspace(input: {
  threadId: string;
  points: Point[];
  then: SnapState;
  now: SnapState;
  thenSkipped: SkippedFile[];
  nowSkipped: SkippedFile[];
  timeZone?: string;
}): WorkspacePlan {
  const { points, then, now } = input;
  const first = points[0], last = points[points.length - 1];
  const spans = turnSpans(points);
  const keys = new Set([...first.items.keys(), ...last.items.keys()]);
  const raw: RewindItem[] = [];
  for (const key of keys) {
    const a = first.items.get(key), b = last.items.get(key);
    if (content(a, key) === content(b, key)) continue;
    // The last time it changed on the way here.
    let i = points.length - 2;
    while (i > 0 && content(points[i].items.get(key), key) === content(b, key)) i--;
    const owner = ownerOf(points[i], points[i + 1], spans);
    const kind = key.slice(0, key.indexOf(':')) as ItemKind;
    let who: ChangeOwner = owner === input.threadId ? 'chat' : 'outside';
    let why: string | undefined;
    const when = shortWhen(points[i + 1].at, input.timeZone);
    if (kind === 'page') {
      const page = now.pages[key.slice(5)];
      if (page?.by === 'you') { who = 'you'; why = `You changed it since (${shortWhen(page.at, input.timeZone)}).`; }
    }
    const change = a === undefined ? 'out' : b === undefined ? 'back' : 'changed';
    // When it was done is known to the snapshot after it: "Made by another chat on this card (Dec 13, 5:01 PM)."
    const did = change === 'out' ? 'Made' : change === 'back' ? 'Removed' : 'Changed';
    if (who === 'outside') why = owner ? `${did} by another chat on this card (${when}).` : `${did} outside this chat (${when}).`;
    raw.push({ key, keys: [key], kind, name: itemName(key, then, now), change, owner: who, ...(why ? { why } : {}) });
  }
  // A file block and its file are one tab: listed once, put back together when they changed the same way.
  const items: RewindItem[] = [];
  const byPath = new Map<string, RewindItem>();
  for (const item of raw) if (item.kind === 'block') {
    const block = [...now.blocks, ...then.blocks].find((b) => `block:${b.id}` === item.key);
    if (block?.kind === 'file') byPath.set(block.path, item);
  }
  for (const item of raw) {
    if (item.kind === 'file') {
      const tab = byPath.get(item.key.slice(5));
      if (tab && tab.owner === item.owner) { tab.keys.push(item.key); if (tab.change === 'changed') tab.change = item.change === 'changed' ? 'changed' : tab.change; continue; }
    }
    items.push(item);
  }
  // A tab this chat made that he worked in since: the tab is the chat's, what he filled in is his.
  for (const item of items) {
    if (item.kind !== 'page' || item.owner !== 'you') continue;
    const tab = items.find((t) => t.kind === 'block' && t.key === `block:${item.key.slice(5)}`);
    if (tab && tab.owner === 'chat' && tab.change === 'out') {
      tab.owner = 'you';
      tab.why = `Made by this chat, but you filled it in since (${shortWhen(now.pages[item.key.slice(5)]?.at ?? last.at, input.timeZone)}).`;
      tab.keys.push(...item.keys);
      items.splice(items.indexOf(item), 1);
    }
  }
  // Files kept out of the snapshots that changed: never claimed as put back.
  const seen = new Map(input.thenSkipped.map((f) => [f.path, f]));
  const notCovered: string[] = [];
  for (const f of input.nowSkipped) {
    const was = seen.get(f.path);
    if (!was || was.size !== f.size || was.mtime !== f.mtime) notCovered.push(f.path);
    seen.delete(f.path);
  }
  for (const f of seen.values()) notCovered.push(f.path);
  // A skipped file that was kept on one side only reads as made or removed: it is not covered either way.
  const covered = items.filter((item) => !(item.kind === 'file' && notCovered.includes(item.key.slice(5))));
  return { items: covered.sort((x, y) => order(x) - order(y)), notCovered: notCovered.sort() };
}

const order = (item: RewindItem) => ({ block: 0, tab: 1, page: 2, file: 3 })[item.kind];

/** What a rewind of the workspace would put back: this chat's changes, and the others he chose to put back. */
export function chosenItems(plan: WorkspacePlan, putBack: readonly string[]): RewindItem[] {
  return plan.items.filter((item) => item.owner === 'chat' || putBack.includes(item.key));
}

// ---- Putting a state back.

/**
 * The blocks after putting back the chosen ones: a block put back is the snapshot's (in its place there), a block
 * that was not there then is taken off; every other block stays as it is now.
 */
export function restoredBlocks(now: WorkBlock[], then: WorkBlock[], keys: readonly string[]): WorkBlock[] {
  const wanted = new Set(keys.filter((k) => k.startsWith('block:')).map((k) => k.slice(6)));
  if (wanted.size === 0) return now;
  const thenById = new Map(then.map((b) => [b.id, b]));
  const out = now.filter((b) => !wanted.has(b.id) || thenById.has(b.id)).map((b) => (wanted.has(b.id) ? thenById.get(b.id)! : b));
  // Blocks that come back go where they were: after the block that was before them then, else first.
  then.forEach((block, index) => {
    if (!wanted.has(block.id) || out.some((b) => b.id === block.id)) return;
    let at = 0;
    for (let k = index - 1; k >= 0; k--) { const before = out.findIndex((b) => b.id === then[k].id); if (before >= 0) { at = before + 1; break; } }
    out.splice(at, 0, block);
  });
  return out;
}

/** The added pages after putting back the chosen ones. */
export function restoredTabs(now: string[], then: string[], keys: readonly string[]): string[] {
  const wanted = new Set(keys.filter((k) => k.startsWith('tab:')).map((k) => k.slice(4)));
  const kept = now.filter((url) => !wanted.has(url) || then.includes(url));
  for (const url of then) if (wanted.has(url) && !kept.includes(url)) kept.push(url);
  return kept;
}

// ---- The words of the card and the done line (shared by the page and the tests).

export type RewindChoice = 'both' | 'chat' | 'work';

/** What a rewind to one of his messages would do, as the card shows it before he presses Rewind. */
export interface RewindPlanView {
  index: number;
  at: string;
  when: string;                    // "Dec 10, 6:22 PM"
  messages: number;                // how many messages leave the chat
  text: string;                    // his words, for the composer
  working: boolean;
  workspace: { available: true; items: RewindItem[]; notCovered: string[] } | { available: false; reason: string; items: []; notCovered: [] };
  outward: string;                 // the card's footer: what went outside the Journal since, and cannot come back
}

/** What a rewind answers when it is done: the line the chat shows (with Undo), and his words for the composer. */
export interface RewindDone { id: string; words: string; text: string | null; choice: RewindChoice }

/** What the chosen items do to the tabs, in a few words: "2 tabs came out and 1 came back". */
export function changedWords(items: Pick<RewindItem, 'change'>[]): string {
  const out = items.filter((i) => i.change === 'out').length;
  const back = items.filter((i) => i.change === 'back').length;
  const changed = items.filter((i) => i.change === 'changed').length;
  const parts: string[] = [];
  if (out) parts.push(`${out} ${out === 1 ? 'thing' : 'things'} came out`);
  if (back) parts.push(`${back} came back`);
  if (changed) parts.push(`${changed} went back to ${changed === 1 ? 'how it was' : 'how they were'}`);
  if (parts.length === 0) return 'nothing in the workspace changed';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** The one line under the chat after a rewind. */
export function doneWords(choice: RewindChoice, when: string, messages: number, items: Pick<RewindItem, 'change'>[]): string {
  if (choice === 'chat') return `Rewound the chat to ${when}. ${messages} ${messages === 1 ? 'message' : 'messages'} left it; the workspace stayed as it was.`;
  if (choice === 'work') return `Put the workspace back to ${when}: ${changedWords(items)}. The chat is as it was.`;
  return `Rewound to ${when}. ${messages} ${messages === 1 ? 'message' : 'messages'} left the chat; ${changedWords(items)}.`;
}

/** "A, B and C". */
export function listWords(names: string[]): string {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
