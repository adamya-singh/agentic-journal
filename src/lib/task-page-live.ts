// What makes a page OpenClaw made (lib/task-page.ts) live: what he does on it is told to OpenClaw as it happens
// (journal.tell, kept in a log per page that readers follow with a cursor), a press can ask OpenClaw for something
// that is streamed into the page as it is written (journal.live), and the page's boxes keep the arrangement he
// dragged them into (journal.box, the layout). Pure: no filesystem. The bridge, the tab, the routes, the chat's
// brief and the tests share it.

// ---- Limits.

/** An event's type, e.g. "answer", "miss", "hint". */
export const PAGE_TELL_TYPE_MAX = 60;
/** An event's data, as JSON. */
export const PAGE_TELL_DATA_MAX = 2048;
/** What a live request asks, in characters. */
export const PAGE_LIVE_ASK_MAX = 2000;
/** What a live request is about, as JSON. */
export const PAGE_LIVE_ABOUT_MAX = 8 * 1024;
/** Live turns running at once on one page, and started in a minute. */
export const PAGE_LIVE_RUNNING_MAX = 3;
export const PAGE_LIVE_PER_MINUTE = 20;
/** How much of a page's source its live session is told when it starts. */
export const PAGE_SOURCE_TOLD = 60 * 1024;
/** The events kept per page; older ones are dropped and the count goes on. */
export const PAGE_EVENTS_KEPT = 2000;
/** The events a chat is told of at once, newest kept. */
export const PAGE_EVENTS_TOLD = 40;
/** Events one post may carry. */
export const PAGE_EVENTS_PER_POST = 100;
/** The saved arrangement of a page's boxes, as JSON. */
export const PAGE_LAYOUT_MAX = 64 * 1024;

const jsonBytes = (json: string) => new TextEncoder().encode(json).length;

/** Any value as JSON within a size, or null when it is not JSON or too big. `undefined` is null. */
function jsonWithin(raw: unknown, max: number): { value: unknown } | null {
  let json: string | undefined;
  try { json = JSON.stringify(raw === undefined ? null : raw); } catch { return null; }
  if (json === undefined || jsonBytes(json) > max) return null;
  return { value: JSON.parse(json) };
}

// ---- journal.tell: free events.

export interface PageEventIn { type: string; data: unknown }
/** An event as the log keeps it. */
export interface PageEvent extends PageEventIn { seq: number; at: string }

const EVENT_TYPE = /^[A-Za-z0-9][\w.:-]*$/;

/** An event the page told, read carefully; null for anything else (the bridge already warned the page). */
export function readTellEvent(raw: unknown): PageEventIn | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { type, data } = raw as Record<string, unknown>;
  if (typeof type !== 'string' || type.length > PAGE_TELL_TYPE_MAX || !EVENT_TYPE.test(type)) return null;
  const json = jsonWithin(data, PAGE_TELL_DATA_MAX);
  return json ? { type, data: json.value } : null;
}

/** When the tab says an event happened: its stamp when it is a time that could be, else now. */
export function eventTime(raw: unknown, now: Date): string {
  const at = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(at) && at <= now.getTime() + 60_000 && at > now.getTime() - 7 * 86_400_000 ? new Date(at).toISOString() : now.toISOString();
}

/** A page's log read back from its lines (JSONL), in order; lines that are not events are skipped. */
export function readEventLog(text: string): PageEvent[] {
  const out: PageEvent[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const raw = JSON.parse(line) as Record<string, unknown>;
      if (typeof raw.seq === 'number' && Number.isInteger(raw.seq) && raw.seq > 0 && typeof raw.type === 'string' && typeof raw.at === 'string'
        && (out.length === 0 || raw.seq > out[out.length - 1]!.seq)) {
        out.push({ seq: raw.seq, type: raw.type, data: raw.data === undefined ? null : raw.data, at: raw.at });
      }
    } catch { /* a torn line */ }
  }
  return out;
}

/** New events numbered on from the log's last one. */
export function numberEvents(log: PageEvent[], events: Array<PageEventIn & { at: string }>): PageEvent[] {
  let seq = log.length ? log[log.length - 1]!.seq : 0;
  return events.map((event) => ({ seq: ++seq, type: event.type, data: event.data, at: event.at }));
}

/** The log as kept: the newest PAGE_EVENTS_KEPT. */
export const trimEventLog = (log: PageEvent[], kept = PAGE_EVENTS_KEPT): PageEvent[] => (log.length > kept ? log.slice(log.length - kept) : log);

/** The events after a reader's cursor, at most `cap` of them, newest kept, and how many were left out. */
export function eventsAfter(log: PageEvent[], after: number, cap = Infinity): { events: PageEvent[]; skipped: number } {
  const newer = log.filter((event) => event.seq > after);
  const skipped = Math.max(0, newer.length - cap);
  return { events: skipped ? newer.slice(skipped) : newer, skipped };
}

const two = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EVENT_DATA_SHOWN = 400;

/** One event as a chat reads it: `12:04:31 miss {"q":"P7"}` (the day too when it was not today). */
export function pageEventLine(event: PageEvent, now: Date): string {
  const at = new Date(event.at);
  const time = `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  const sameDay = at.toDateString() === now.toDateString();
  const data = event.data === null ? '' : JSON.stringify(event.data);
  const shown = data.length > EVENT_DATA_SHOWN ? `${data.slice(0, EVENT_DATA_SHOWN)}…` : data;
  return `${sameDay ? '' : `${MONTHS[at.getMonth()]} ${at.getDate()} `}${time} ${event.type}${shown ? ` ${shown}` : ''}`;
}

/** What a reader is told of the events after its cursor: a heading and one line each; nothing when there are none. */
export function pageEventLines(read: { events: PageEvent[]; skipped: number }, now: Date, heading = 'What he did on it since you last looked'): string[] {
  if (read.events.length === 0) return [];
  return [
    `${heading} (oldest first${read.skipped ? `; ${read.skipped} older ones not shown` : ''}):`,
    ...read.events.map((event) => pageEventLine(event, now)),
  ];
}

// ---- journal.live: a turn streamed into the page.

export interface LiveRequest { ask: string; about: unknown }

/** A live request as the page sent it, or why it is refused. */
export function readLiveRequest(raw: { ask?: unknown; about?: unknown }): LiveRequest | { error: string } {
  if (typeof raw.ask !== 'string' || raw.ask.trim() === '') return { error: 'journal.live needs an ask: what to write.' };
  if (raw.ask.length > PAGE_LIVE_ASK_MAX) return { error: `journal.live: the ask is over ${PAGE_LIVE_ASK_MAX} characters.` };
  const about = jsonWithin(raw.about, PAGE_LIVE_ABOUT_MAX);
  if (!about) return { error: `journal.live: about must be JSON of at most ${PAGE_LIVE_ABOUT_MAX / 1024} KB.` };
  return { ask: raw.ask.trim(), about: about.value };
}

/** The OpenClaw session of a page's live turns: one per page, kept warm. */
export function liveSessionKey(taskId: string, block: string): string {
  const safe = (text: string, max: number) => text.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'x';
  return `agent:main:journal-live-${safe(taskId, 60)}-${safe(block, 40)}`;
}

/** What a live turn is told the first time its session hears of the page (and again when the page was rewritten). */
export function liveRules(page: { label: string; path: string; source: string; rewritten?: boolean }): string[] {
  const cut = page.source.length > PAGE_SOURCE_TOLD;
  return [
    ...(page.rewritten ? ['[The page was rewritten since your last answer. Its source now follows.]'] : [
      `[You are answering inside a page he is looking at in the Journal: "${page.label}" (~/.openclaw/workspace/${page.path}). The page's code asks you for something when he presses a button, and every character you write is drawn on the page as you write it.`,
      'Answer with exactly what the request asks for, in exactly the shape it asks for, and nothing else: no greeting, no preamble, no closing line, no markdown fences, no notes about what you did. Use no tools. Put what he can use first.',
      'Each turn tells you what he did on the page since your last answer, his state on it when it changed, and the request.]',
    ]),
    `The page's source${cut ? `, the first ${PAGE_SOURCE_TOLD} of ${page.source.length} characters` : ''}:`,
    cut ? page.source.slice(0, PAGE_SOURCE_TOLD) : page.source,
    '[End of the page\'s source.]',
  ];
}

/**
 * One live turn's message: the rules and the page when the session has not heard of it (or of this version of it),
 * what he did since the last turn, his state when it changed (cut at `stateTold`), and the request.
 */
export function liveTurnMessage(input: {
  prime: { label: string; path: string; source: string; rewritten?: boolean } | null;
  events: { events: PageEvent[]; skipped: number };
  state: unknown | undefined;          // undefined: not changed since the last turn
  stateTold: number;
  request: LiveRequest;
  now: Date;
}): string {
  const lines: string[] = input.prime ? liveRules(input.prime) : [];
  lines.push(...pageEventLines(input.events, input.now, 'What he did on the page since your last answer'));
  if (input.state !== undefined) {
    const json = JSON.stringify(input.state);
    const cut = json.length > input.stateTold;
    lines.push(`His state on the page now${cut ? `, the first ${input.stateTold} of ${json.length} characters` : ''}:`, cut ? json.slice(0, input.stateTold) : json);
  }
  lines.push('The request (from the page, on his press). Answer it now:', input.request.ask);
  if (input.request.about !== null) lines.push(`About: ${JSON.stringify(input.request.about)}`);
  return lines.join('\n');
}

/** What the log keeps of a finished live turn, so a chat knows what was asked on the page: the start of the ask and
 *  the short plain fields of `about` (which question, his pick), not the page's whole prompt. */
export function liveEvent(request: LiveRequest, chars: number, stopped: boolean): PageEventIn {
  const ask = request.ask.length > LIVE_ASK_KEPT ? `${request.ask.slice(0, LIVE_ASK_KEPT)}…` : request.ask;
  const about: Record<string, string | number | boolean> = {};
  if (request.about !== null && typeof request.about === 'object' && !Array.isArray(request.about)) {
    for (const [key, value] of Object.entries(request.about)) {
      if (Object.keys(about).length >= 8) break;
      if ((typeof value === 'string' && value.length <= 80) || typeof value === 'number' || typeof value === 'boolean') about[key] = value;
    }
  } else if (typeof request.about === 'string' || typeof request.about === 'number') about.value = typeof request.about === 'string' ? request.about.slice(0, 80) : request.about;
  return {
    type: 'live',
    data: { ask, ...(Object.keys(about).length ? { about } : {}), chars, ...(stopped ? { stopped: true } : {}) },
  };
}
const LIVE_ASK_KEPT = 160;

// ---- The stream of a live answer (text/event-stream).

export type LiveStreamEvent = { event: 'delta'; text: string } | { event: 'done'; text: string } | { event: 'error'; error: string } | { event: 'status'; phase: string; ahead?: number };

/** A phase of a live turn as the page is told it: a short word, or nothing. */
export const livePhase = (raw: unknown): string | null => (typeof raw === 'string' && /^[a-z][a-z_]{0,39}$/.test(raw) ? raw : null);

/** One event of the answer, as sent. */
export function sseFrame(event: LiveStreamEvent): string {
  const data = event.event === 'error' ? { error: event.error } : event.event === 'status' ? { phase: event.phase, ...(event.ahead !== undefined ? { ahead: event.ahead } : {}) } : { text: event.text };
  return `event: ${event.event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** The whole events in what has arrived so far, and what is left over for the next chunk. Comments and unknown events are skipped. */
export function readSse(buffer: string): { events: LiveStreamEvent[]; rest: string } {
  const events: LiveStreamEvent[] = [];
  const text = buffer.replace(/\r\n?/g, '\n');
  let at = 0;
  for (;;) {
    const end = text.indexOf('\n\n', at);
    if (end === -1) break;
    const frame = text.slice(at, end);
    at = end + 2;
    let name = 'message';
    const data: string[] = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') name = value;
      else if (field === 'data') data.push(value);
    }
    if (!data.length) continue;
    try {
      const parsed = JSON.parse(data.join('\n')) as Record<string, unknown>;
      if ((name === 'delta' || name === 'done') && typeof parsed.text === 'string') events.push({ event: name, text: parsed.text });
      else if (name === 'status' && livePhase(parsed.phase)) {
        const ahead = typeof parsed.ahead === 'number' && Number.isInteger(parsed.ahead) && parsed.ahead >= 0 ? parsed.ahead : undefined;
        events.push({ event: 'status', phase: parsed.phase as string, ...(ahead !== undefined ? { ahead } : {}) });
      }
      else if (name === 'error') events.push({ event: 'error', error: typeof parsed.error === 'string' && parsed.error ? parsed.error : 'OpenClaw could not answer.' });
    } catch { /* not ours */ }
  }
  return { events, rest: text.slice(at) };
}

// ---- The arrangement of a page's boxes.

/** The widths a box snaps to, as fractions of its container. */
export const BOX_WIDTHS = ['1/4', '1/3', '1/2', '2/3', '3/4', '1'] as const;
export type BoxWidth = (typeof BOX_WIDTHS)[number];
export const BOX_HEIGHT_MIN = 48;
export const BOX_HEIGHT_MAX = 8000;
const LAYOUT_ID = /^[^\u0000-\u001f]{1,80}$/;
const LAYOUT_CONTAINERS_MAX = 200;
const LAYOUT_BOXES_MAX = 2000;

/** Where his boxes are: the order of box ids in each container (by its key), and each box's width and height. */
export interface PageLayout {
  order: Record<string, string[]>;
  size: Record<string, { w?: BoxWidth; h?: number }>;
}

/** A layout as the page sent it (or as it was kept), cleaned; null when it holds nothing, or is not one. */
export function readPageLayout(raw: unknown): PageLayout | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { order, size } = raw as Record<string, unknown>;
  const out: PageLayout = { order: {}, size: {} };
  let boxes = 0;
  if (order && typeof order === 'object' && !Array.isArray(order)) {
    for (const [key, ids] of Object.entries(order as Record<string, unknown>).slice(0, LAYOUT_CONTAINERS_MAX)) {
      if (!LAYOUT_ID.test(key) || !Array.isArray(ids)) continue;
      const kept = [...new Set(ids.filter((id): id is string => typeof id === 'string' && LAYOUT_ID.test(id)))].slice(0, LAYOUT_BOXES_MAX - boxes);
      boxes += kept.length;
      if (kept.length) out.order[key] = kept;
    }
  }
  if (size && typeof size === 'object' && !Array.isArray(size)) {
    for (const [id, each] of Object.entries(size as Record<string, unknown>).slice(0, LAYOUT_BOXES_MAX)) {
      if (!LAYOUT_ID.test(id) || !each || typeof each !== 'object') continue;
      const { w, h } = each as Record<string, unknown>;
      const one: { w?: BoxWidth; h?: number } = {};
      if (typeof w === 'string' && (BOX_WIDTHS as readonly string[]).includes(w) && w !== '1') one.w = w as BoxWidth;
      if (typeof h === 'number' && Number.isFinite(h)) one.h = Math.round(Math.min(BOX_HEIGHT_MAX, Math.max(BOX_HEIGHT_MIN, h)));
      if (one.w || one.h) out.size[id] = one;
    }
  }
  if (!Object.keys(out.order).length && !Object.keys(out.size).length) return null;
  if (jsonBytes(JSON.stringify(out)) > PAGE_LAYOUT_MAX) return null;
  return out;
}
