// What makes a page OpenClaw made live (lib/task-page-live.ts, lib/task-page-boxes.ts, lib/openclaw-live.ts): what he
// does on it is kept in a log readers follow with a cursor, a press streams an answer into it, and the arrangement
// of its boxes is kept apart from his state. The box kit's dragging is checked in a real browser by hand (see the
// scratch harness named in the change); its pure parts run here from the same source the page gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { nextWorkRecord, resolveWork } from '../src/lib/hook-work';
import type { WorkBlock } from '../src/lib/shapes/work';
import { framePage, pageContract, readPageMessage } from '../src/lib/task-page';
import { KIT_LIB_JS } from '../src/lib/task-page-boxes';
import {
  eventsAfter, eventTime, liveEvent, liveSessionKey, liveTurnMessage, numberEvents, pageEventLine, pageEventLines, PAGE_EVENTS_KEPT, PAGE_LIVE_ASK_MAX,
  PAGE_SOURCE_TOLD, PAGE_TELL_DATA_MAX, readEventLog, readLiveRequest, readPageLayout, readSse, readTellEvent, sseFrame, trimEventLog, type PageEvent,
} from '../src/lib/task-page-live';
import { deriveSurfaces } from '../src/lib/task-surfaces';
import { workspaceBrief, workspaceView } from '../src/lib/task-workspace';

const TASK = 'bbcef1b7-24a2-4440-b00f-553854bc7fc8';
const lib = new Function(`${KIT_LIB_JS}; return { mergeOrder, snapWidth, liveLines };`)() as {
  mergeOrder(current: string[], saved: string[], has: (id: string) => boolean): string[];
  snapWidth(px: number, inner: number, gap: number): string;
  liveLines(st: { rest: string; n: number }, chunk: string, end: boolean): [string, number][];
};

test('what the page tells is a short type and small JSON, or it is dropped', () => {
  assert.deepEqual(readTellEvent({ type: 'miss', data: { q: 'P7', picked: 'b' } }), { type: 'miss', data: { q: 'P7', picked: 'b' } });
  assert.deepEqual(readTellEvent({ type: 'open' }), { type: 'open', data: null });
  for (const bad of [null, 'miss', { type: '' }, { type: 'x'.repeat(61) }, { type: 'has space' }, { type: 'big', data: 'x'.repeat(PAGE_TELL_DATA_MAX) }, { type: 'fn', data: () => 1 }]) {
    assert.equal(readTellEvent(bad), null, JSON.stringify(bad));
  }
  const now = new Date('2026-12-12T15:00:00Z');
  assert.equal(eventTime('2026-12-12T14:59:00.000Z', now), '2026-12-12T14:59:00.000Z');
  assert.equal(eventTime('2027-01-01T00:00:00Z', now), now.toISOString());
  assert.equal(eventTime('soon', now), now.toISOString());
});

test('a page’s log numbers its events on, keeps the newest, and a cursor reads what came after it', () => {
  const at = '2026-12-12T12:04:31.000Z';
  const first = numberEvents([], [{ type: 'a', data: null, at }, { type: 'b', data: 1, at }]);
  assert.deepEqual(first.map((e) => e.seq), [1, 2]);
  const more = numberEvents(first, [{ type: 'c', data: null, at }]);
  assert.equal(more[0]!.seq, 3);
  const log = [...first, ...more];
  assert.deepEqual(readEventLog(`${log.map((e) => JSON.stringify(e)).join('\n')}\n{"seq":2,"type":"old","at":"x"}\n{torn`), log);
  assert.deepEqual(eventsAfter(log, 1), { events: log.slice(1), skipped: 0 });
  assert.deepEqual(eventsAfter(log, 0, 2), { events: log.slice(1), skipped: 1 });
  const long = numberEvents([], Array.from({ length: PAGE_EVENTS_KEPT + 5 }, () => ({ type: 'x', data: null, at })));
  const kept = trimEventLog(long);
  assert.equal(kept.length, PAGE_EVENTS_KEPT);
  assert.equal(kept[0]!.seq, 6);
  assert.equal(numberEvents(kept, [{ type: 'y', data: null, at }])[0]!.seq, PAGE_EVENTS_KEPT + 6);
});

test('a chat reads each event as one compact line, the day only when it was not today', () => {
  const event: PageEvent = { seq: 4, type: 'miss', data: { q: 'P7', picked: 'b', ans: 'c' }, at: new Date(2026, 11, 12, 12, 4, 31).toISOString() };
  assert.equal(pageEventLine(event, new Date(2026, 11, 12, 18)), '12:04:31 miss {"q":"P7","picked":"b","ans":"c"}');
  assert.equal(pageEventLine({ ...event, data: null }, new Date(2026, 11, 13, 9)), 'Dec 12 12:04:31 miss');
  assert.match(pageEventLine({ ...event, data: 'x'.repeat(1000) }, new Date(2026, 11, 12)), /x…$/);
  assert.deepEqual(pageEventLines({ events: [], skipped: 0 }, new Date()), []);
  assert.match(pageEventLines({ events: [event], skipped: 3 }, new Date(2026, 11, 12))[0]!, /since you last looked \(oldest first; 3 older ones not shown\):$/);
});

test('the chat on a page hears what he did since it last looked, and nothing when he did nothing', () => {
  const blocks: WorkBlock[] = [{ kind: 'file', id: 'exam', path: 'exam/Practice.html', label: 'Practice exam' }];
  const now = new Date(2026, 11, 10, 12, 0);
  const work = resolveWork(null, nextWorkRecord(undefined, { taskId: TASK, blocks }, now), 'Study');
  const view = workspaceView({ taskId: TASK, title: 'Study', work, surfaces: deriveSurfaces({ links: [], next: null, work: null }), pageStates: {} });
  const on = { kind: 'file' as const, label: 'Practice exam', block: 'exam' };
  const events: PageEvent[] = [{ seq: 9, type: 'answer', data: { q: 'P1', picked: 'a' }, at: new Date(2026, 11, 10, 11, 58, 2).toISOString() }];
  const told = workspaceBrief(view, 'where', on, { events, skipped: 0, now });
  assert.match(told, /Nothing has been filled in on it yet\.\nWhat he did on it since you last looked \(oldest first\):\n11:58:02 answer \{"q":"P1","picked":"a"\}\]$/);
  assert.doesNotMatch(workspaceBrief(view, 'where', on, { events: [], skipped: 0, now }), /since you last looked/);
  assert.doesNotMatch(workspaceBrief(view, 'where', { kind: 'work', label: 'Work' }, { events, skipped: 0, now }), /answer/);
});

test('a live request is an ask and some JSON, within limits', () => {
  assert.deepEqual(readLiveRequest({ ask: '  Five more like P7  ', about: { q: 'P7' } }), { ask: 'Five more like P7', about: { q: 'P7' } });
  assert.deepEqual(readLiveRequest({ ask: 'x' }), { ask: 'x', about: null });
  assert.match((readLiveRequest({ ask: ' ' }) as { error: string }).error, /needs an ask/);
  assert.match((readLiveRequest({ ask: 'x'.repeat(PAGE_LIVE_ASK_MAX + 1) }) as { error: string }).error, /over 2000/);
  assert.match((readLiveRequest({ ask: 'x', about: 'y'.repeat(9000) }) as { error: string }).error, /8 KB/);
  assert.equal(liveSessionKey(TASK, 'Exam Page!'), `agent:main:journal-live-${TASK}-exam-page`);
});

test('a live turn is shown the page once, then only what is new, and the request', () => {
  const now = new Date(2026, 11, 12, 12, 10);
  const request = { ask: 'Three more like P7, one JSON object per line.', about: { q: 'P7' } };
  const first = liveTurnMessage({ prime: { label: 'Exam', path: 'exam/x.html', source: '<h1>Exam</h1>' }, events: { events: [], skipped: 0 }, state: { a: 1 }, stateTold: 10, request, now });
  assert.match(first, /^\[You are answering inside a page he is looking at in the Journal: "Exam" \(~\/\.openclaw\/workspace\/exam\/x\.html\)/);
  assert.match(first, /no greeting, no preamble, no closing line, no markdown fences.*Use no tools\. Put what he can use first\./);
  assert.match(first, /The page's source:\n<h1>Exam<\/h1>\n/);
  assert.match(first, /His state on the page now:\n\{"a":1\}\nThe request \(from the page, on his press\)\. Answer it now:\nThree more like P7, one JSON object per line\.\nAbout: \{"q":"P7"\}$/);
  const later = liveTurnMessage({ prime: null, events: { events: [{ seq: 3, type: 'miss', data: { q: 'P7' }, at: new Date(2026, 11, 12, 12, 9).toISOString() }], skipped: 0 }, state: undefined, stateTold: 10, request: { ask: 'Why?', about: null }, now });
  assert.equal(later, 'What he did on the page since your last answer (oldest first):\n12:09:00 miss {"q":"P7"}\nThe request (from the page, on his press). Answer it now:\nWhy?');
  const big = liveTurnMessage({ prime: { label: 'E', path: 'e.html', source: 'x'.repeat(PAGE_SOURCE_TOLD + 5), rewritten: true }, events: { events: [], skipped: 0 }, state: 'y'.repeat(30), stateTold: 10, request, now });
  assert.match(big, /^\[The page was rewritten since your last answer\./);
  assert.match(big, new RegExp(`the first ${PAGE_SOURCE_TOLD} of ${PAGE_SOURCE_TOLD + 5} characters`));
  assert.match(big, /His state on the page now, the first 10 of 32 characters:\n"yyyyyyyyy\n/);
  assert.deepEqual(liveEvent(request, 120, false), { type: 'live', data: { ask: request.ask, about: { q: 'P7' }, chars: 120 } });
  assert.deepEqual(liveEvent({ ask: 'x', about: null }, 0, true).data, { ask: 'x', chars: 0, stopped: true });
  // The page's long prompt and the whole question are not the chat's news: the start of the ask and the short fields.
  const long = liveEvent({ ask: 'Write 3 new questions. '.repeat(20), about: { q: 'P1', picked: 'a', answer: 'c', question: 'q'.repeat(200), options: { a: 'x' } } }, 900, false).data as { ask: string; about: unknown };
  assert.equal(long.ask.length, 161);
  assert.deepEqual(long.about, { q: 'P1', picked: 'a', answer: 'c' });
});

test('the answer streams as events that read back the same, however the chunks fall', () => {
  const frames = [sseFrame({ event: 'status', phase: 'queued', ahead: 1 }), sseFrame({ event: 'delta', text: 'a\nb "c"' }), ': a comment\n\n', sseFrame({ event: 'done', text: 'a\nb "c"' }), sseFrame({ event: 'error', error: 'No.' })].join('');
  const whole = readSse(frames);
  assert.deepEqual(whole, { events: [{ event: 'status', phase: 'queued', ahead: 1 }, { event: 'delta', text: 'a\nb "c"' }, { event: 'done', text: 'a\nb "c"' }, { event: 'error', error: 'No.' }], rest: '' });
  // Cut anywhere, carried over: the same events.
  for (let cut = 1; cut < frames.length; cut += 7) {
    const one = readSse(frames.slice(0, cut));
    const two = readSse(one.rest + frames.slice(cut));
    assert.deepEqual([...one.events, ...two.events], whole.events, `cut at ${cut}`);
  }
  assert.deepEqual(readSse('event: status\ndata: {"phase":"Bad Phase"}\n\n').events, []);
});

test('a layout is cleaned: known widths, heights in range, ids that fit; nothing in it is null', () => {
  assert.deepEqual(readPageLayout({ order: { main: ['B', 'A', 'B', 3], '': ['x'] }, size: { B: { w: '1/2' }, C: { w: '1' }, D: { h: 12 }, E: { h: 99999, w: '2/5' }, F: 'x' } }),
    { order: { main: ['B', 'A'] }, size: { B: { w: '1/2' }, D: { h: 48 }, E: { h: 8000 } } });
  assert.equal(readPageLayout({ order: {}, size: {} }), null);
  assert.equal(readPageLayout(null), null);
  assert.equal(readPageLayout([]), null);
});

test('the kit’s pure parts: putting an order back, snapping a width, splitting a stream into lines', () => {
  const has = (id: string) => id !== 'gone';
  // Boxes the saved order knows take its order in their places; unknown ones stay where they are.
  assert.deepEqual(lib.mergeOrder(['A', 'X', 'B', 'C'], ['C', 'A', 'B'], has), ['C', 'X', 'A', 'B']);
  // A known box from elsewhere comes after; a box that is gone is skipped.
  assert.deepEqual(lib.mergeOrder(['A', 'B'], ['B', 'gone', 'Z', 'A'], has), ['B', 'Z', 'A']);
  assert.deepEqual(lib.mergeOrder(['A', 'B'], [], has), ['A', 'B']);
  // 800 wide with a 16 px gap: a half is 392, a third 256, a quarter 188.
  assert.deepEqual([392, 400, 256, 190, 790, 540].map((px) => lib.snapWidth(px, 800, 16)), ['1/2', '1/2', '1/3', '1/4', '1', '2/3']);
  const st = { rest: '', n: 0 };
  assert.deepEqual(lib.liveLines(st, '{"a":1}\n{"b"', false), [['{"a":1}', 0]]);
  assert.deepEqual(lib.liveLines(st, ':2}\n\n```json\n  {"c":3}  \n', false), [['{"b":2}', 1], ['{"c":3}', 2]]);
  assert.deepEqual(lib.liveLines(st, 'last', false), []);
  assert.deepEqual(lib.liveLines(st, '', true), [['last', 3]]);
});

test('the Journal takes the new messages a page may send, and refuses what does not fit', () => {
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'tell', event: { type: 'miss', data: { q: 1 } } }), { type: 'tell', event: { type: 'miss', data: { q: 1 } } });
  assert.equal(readPageMessage({ aj: 'page', type: 'tell', event: { type: 'miss', data: 'x'.repeat(5000) } }), null);
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'live', id: 4, ask: 'More', about: { q: 'P7' } }), { type: 'live', id: 4, ask: 'More', about: { q: 'P7' } });
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'live', id: 5, ask: '' }), { type: 'live.bad', id: 5, error: 'journal.live needs an ask: what to write.' });
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'live.stop', id: 4 }), { type: 'live.stop', id: 4 });
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'layout.set', layout: { order: { main: ['A'] }, size: {} } }), { type: 'layout.set', layout: { order: { main: ['A'] }, size: {} } });
  assert.deepEqual(readPageMessage({ aj: 'page', type: 'layout.set', layout: null }), { type: 'layout.set', layout: null });
  assert.equal(readPageMessage({ aj: 'page', type: 'layout.set', layout: 'x' }), null);
  assert.equal(readPageMessage({ aj: 'page', type: 'live', ask: 'no id' }), null);
});

test('the page carries the kit and the arrangement he left, safely, and pages without boxes look as before', () => {
  const page = framePage('<p>x</p>', { theme: 'light', layout: { order: { main: ['</script><b>'] }, size: {} } });
  assert.match(page, /\[data-j-boxes\]\{display:flex!important/);
  assert.match(page, /var boxKit=\(function\(INITIAL\)\{/);
  assert.match(page, /\{"order":\{"main":\["\\u003c\/script>\\u003cb>"\]\},"size":\{\}\}\);/);
  assert.doesNotMatch(page.slice(0, page.indexOf('<body>')), /<\/script><b>/);
  assert.match(framePage('<p>x</p>', { theme: 'light' }), /\}\)\(null\);/);
  // The bridge is still one script, and the page's journal has the new parts.
  assert.equal(page.split('<script data-journal>').length, 2);
  assert.match(page, /tell:tell,\nlive:liveRun,\nbox:boxKit\.api/);
});

test('the rules for a page say how to tell, how to ask live, and how to use boxes', () => {
  const rules = pageContract('http://127.0.0.1:3111', TASK);
  for (const said of [/He should never have to leave the page and type/, /journal\.tell\(type, data\).*never fails and costs nothing/, /Not for key presses, scrolling or mouse moves/, /journal\.tell\("miss", \{ q: "P7", picked: "b", ans: "c" \}\);/,
    /journal\.live\(\{ ask, about \}\)/, /only inside a click or key handler.*not after an await/, /At most 3 at once and 20 a minute/,
    /the exact output shape: whatever the page will draw as it arrives\. Plain sentences, one JSON object per line, SVG or HTML fragments/,
    /run\.onStatus = \(phase, more\)/, /"queued"/, /run\.onText = \(piece, whole\)/, /run\.onLine = \(line, index\)/, /run\.onDone = \(\{ text \}\)/, /error\.stopped is true/, /run\.stop\(\)/,
    /The first words take about 3 seconds\. On his press, show something at once/, /Keep what was streamed in his state/, /"Continue" control that asks again on his press/,
    /journal\.ask\(text\).*For what belongs in the chat: rewriting the page/,
    /BOXES \(optional/, /a page without these attributes is left exactly as you made it/,
    /<div data-j-boxes> whose direct children <section data-j-box="<id>">/, /Write no drag or resize code/, /never set display, width, flex or order/, /journal\.box\.grow\(box, button\)/,
    /journal\.box\.close\(box\)/, /journal\.box\.reset\(\)/, /never by its place/, /An id may come back/]) {
    assert.match(rules, said);
  }
  // Boxes and JSON lines are tools it may use, not the shape of every page.
  assert.doesNotMatch(rules, /Wrap every part of the page in a box|ONE JSON OBJECT PER LINE|open the box AT ONCE/);
});

// ---- The routes, in a data dir of their own.

async function withJournal<T>(run: (dirs: { data: string; root: string; dir: string }) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-live-'));
  const data = path.join(dir, 'data');
  const root = path.join(dir, 'workspace');
  const before = { data: process.env.BACKEND_DATA_DIR, root: process.env.OPENCLAW_WORKSPACE_DIR, fake: process.env.JOURNAL_LIVE_FAKE, log: process.env.JOURNAL_LIVE_LOG };
  process.env.BACKEND_DATA_DIR = data;
  process.env.OPENCLAW_WORKSPACE_DIR = root;
  try {
    fs.mkdirSync(path.join(data, 'tasks'), { recursive: true });
    fs.mkdirSync(path.join(root, 'exam'), { recursive: true });
    fs.writeFileSync(path.join(data, 'tasks', 'have-to-do.json'), JSON.stringify({ _comment: '', tasks: [{ id: TASK, text: 'Study for the midterm' }] }));
    fs.writeFileSync(path.join(root, 'exam', 'Practice.html'), '<h1>Practice exam</h1>');
    const workspace = await import('../src/app/api/tasks/workspace/route');
    await workspace.POST(request('POST', '/api/tasks/workspace', { taskId: TASK, action: 'write', blocks: [{ kind: 'file', id: 'exam', path: 'exam/Practice.html' }, { kind: 'file', id: 'notes', path: 'exam/notes.md' }] }));
    return await run({ data, root, dir });
  } finally {
    for (const [key, value] of [['BACKEND_DATA_DIR', before.data], ['OPENCLAW_WORKSPACE_DIR', before.root], ['JOURNAL_LIVE_FAKE', before.fake], ['JOURNAL_LIVE_LOG', before.log]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const ORIGIN = 'http://127.0.0.1:3000';
const request = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}${url}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

test('events are kept per page, read after a cursor, and only from the Journal’s own pages', async () => {
  await withJournal(async () => {
    const events = await import('../src/app/api/tasks/files/events/route');
    const post = (body: unknown, headers: Record<string, string> = {}) => events.POST(request('POST', '/api/tasks/files/events', body, headers));
    const at = new Date().toISOString();
    const saved = await (await post({ id: TASK, block: 'exam', events: [{ type: 'answer', data: { q: 'P1' }, at }, { type: 'bad type', data: 1 }, { type: 'miss', data: { q: 'P2' }, at }] })).json();
    assert.deepEqual(saved.data, { last: 2, kept: 2 });
    const read = async (after: number) => (await (await events.GET(request('GET', `/api/tasks/files/events?id=${TASK}&block=exam&after=${after}`))).json()).data;
    assert.deepEqual((await read(0)).events.map((e: PageEvent) => [e.seq, e.type]), [[1, 'answer'], [2, 'miss']]);
    assert.deepEqual(await read(2), { events: [], last: 2 });
    assert.equal((await post({ id: TASK, block: 'exam', events: [{ type: 'x' }] }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await post({ id: TASK, block: 'exam', events: [{ type: 'x' }] }, { origin: 'null' })).status, 403);
    assert.equal((await post({ id: TASK, block: 'notes', events: [{ type: 'x' }] })).status, 404);
    assert.equal((await post({ id: TASK, block: 'exam', events: Array.from({ length: 101 }, () => ({ type: 'x' })) })).status, 400);
  });
});

test('the arrangement of a page’s boxes is kept beside his state, and neither write touches the other', async () => {
  await withJournal(async () => {
    const state = await import('../src/app/api/tasks/files/state/route');
    const workspace = await import('../src/app/api/tasks/workspace/route');
    const files = await import('../src/app/api/tasks/files/route');
    const get = async () => (await (await state.GET(request('GET', `/api/tasks/files/state?id=${TASK}&block=exam`))).json()).data;
    const layout = { order: { main: ['B', 'A'] }, size: { B: { w: '1/2' } } };
    assert.deepEqual(await get(), { value: null, at: null, rev: 0, by: null });
    assert.deepEqual((await (await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam&part=layout`, { layout }))).json()).data, { layout });
    // Nothing filled in yet, so still nothing of his state; the layout is there.
    assert.deepEqual(await get(), { value: null, at: null, rev: 0, by: null, layout });
    await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam`, { value: { a: 1 } }));
    await workspace.POST(request('POST', '/api/tasks/workspace', { taskId: TASK, action: 'page-state', id: 'exam', state: { a: 1, marks: {} } }));
    const both = await get();
    assert.deepEqual([both.value, both.rev, both.layout], [{ a: 1, marks: {} }, 2, layout]);
    // Moving a box is not a new version of his state (the tab would hand the page its state again).
    await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam&part=layout`, { layout: { order: { main: ['A', 'B'] }, size: {} } }));
    assert.equal((await get()).rev, 2);
    // The page is served with it, before its own scripts.
    const raw = await files.GET(request('GET', `/api/tasks/files?id=${TASK}&block=exam&raw=1&theme=light`, undefined, { 'sec-fetch-dest': 'iframe' }));
    assert.match(await raw.text(), /\}\)\(\{"order":\{"main":\["A","B"\]\},"size":\{\}\}\);/);
    // Forgotten on reset.
    await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam&part=layout`, { layout: null }));
    assert.equal((await get()).layout, undefined);
    assert.equal((await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam&part=layout`, { nothing: 1 }))).status, 400);
  });
});

/** Every event of a streamed answer, read as the tab reads it. */
async function streamed(res: Response) {
  const text = await res.text();
  return readSse(text).events;
}

test('a live answer streams from OpenClaw’s stand-in, shows the page once, and is told only what is new', async () => {
  await withJournal(async ({ dir }) => {
    const answer = path.join(dir, 'answer.txt');
    const sent = path.join(dir, 'sent.jsonl');
    fs.writeFileSync(answer, '{"prompt":"one"}\n{"prompt":"two"}');
    process.env.JOURNAL_LIVE_FAKE = answer;
    process.env.JOURNAL_LIVE_LOG = sent;
    const live = await import('../src/app/api/tasks/files/live/route');
    const events = await import('../src/app/api/tasks/files/events/route');
    const state = await import('../src/app/api/tasks/files/state/route');
    const ask = (body: Record<string, unknown>, headers: Record<string, string> = {}) => live.POST(request('POST', '/api/tasks/files/live', { id: TASK, block: 'exam', ...body }, headers));
    await events.POST(request('POST', '/api/tasks/files/events', { id: TASK, block: 'exam', events: [{ type: 'miss', data: { q: 'P7' } }] }));
    await state.PUT(request('PUT', `/api/tasks/files/state?id=${TASK}&block=exam`, { value: { answers: { P7: 'b' } } }));

    const res = await ask({ ask: 'Two more like P7, one JSON object per line.', about: { q: 'P7' } });
    assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const got = await streamed(res);
    assert.deepEqual(got.filter((e) => e.event === 'status').map((e) => (e as { phase: string }).phase), ['preparing_workspace', 'preparing_context', 'starting_model', 'writing']);
    assert.equal(got.filter((e) => e.event === 'delta').map((e) => (e as { text: string }).text).join(''), fs.readFileSync(answer, 'utf-8'));
    assert.deepEqual(got.at(-1), { event: 'done', text: fs.readFileSync(answer, 'utf-8') });
    const first = JSON.parse(fs.readFileSync(sent, 'utf-8').trim().split('\n')[0]!);
    assert.equal(first.sessionKey, liveSessionKey(TASK, 'exam'));
    assert.equal(first.thinking, 'off');
    assert.match(first.message, /The page's source:\n<h1>Practice exam<\/h1>/);
    assert.match(first.message, /\d\d:\d\d:\d\d miss \{"q":"P7"\}/);
    assert.match(first.message, /His state on the page now:\n\{"answers":\{"P7":"b"\}\}/);

    // The second turn: no page, no old events, no unchanged state; the first turn is in the log for the chat.
    await ask({ ask: 'Why is b wrong?' }).then(streamed);
    const second = JSON.parse(fs.readFileSync(sent, 'utf-8').trim().split('\n')[1]!).message as string;
    assert.equal(second, 'The request (from the page, on his press). Answer it now:\nWhy is b wrong?');
    const log = (await (await events.GET(request('GET', `/api/tasks/files/events?id=${TASK}&block=exam&after=0`))).json()).data.events as PageEvent[];
    assert.deepEqual(log.map((e) => e.type), ['miss', 'live', 'live']);
    assert.deepEqual(log[1]!.data, { ask: 'Two more like P7, one JSON object per line.', about: { q: 'P7' }, chars: 33 });

    // The page rewritten: shown again.
    fs.writeFileSync(path.join(path.dirname(sent), 'workspace', 'exam', 'Practice.html'), '<h1>Practice exam, v2</h1>');
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(path.dirname(sent), 'workspace', 'exam', 'Practice.html'), t, t);
    await ask({ ask: 'Again' }).then(streamed);
    assert.match(JSON.parse(fs.readFileSync(sent, 'utf-8').trim().split('\n')[2]!).message, /^\[The page was rewritten since your last answer\.[\s\S]*v2/);

    // Refused: not this app, not a page, no ask.
    assert.equal((await ask({ ask: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await live.POST(request('POST', '/api/tasks/files/live', { id: TASK, block: 'notes', ask: 'x' }))).status, 404);
    assert.equal((await ask({ ask: '' })).status, 400);
  });
});

test('a page’s live turns wait their turn and say so, and a stopped one stops', async () => {
  await withJournal(async ({ dir }) => {
    const answer = path.join(dir, 'answer.txt');
    fs.writeFileSync(answer, 'x'.repeat(200));
    process.env.JOURNAL_LIVE_FAKE = answer;
    delete process.env.JOURNAL_LIVE_LOG;
    const live = await import('../src/app/api/tasks/files/live/route');
    const stop = new AbortController();
    const one = await live.POST(new NextRequest(`${ORIGIN}/api/tasks/files/live`, { method: 'POST', signal: stop.signal, body: JSON.stringify({ id: TASK, block: 'exam', ask: 'long one' }) }));
    const two = await live.POST(request('POST', '/api/tasks/files/live', { id: TASK, block: 'exam', ask: 'second' }));
    const reader = one.body!.getReader();
    await reader.read();
    setTimeout(() => void reader.cancel(), 150);
    const second = await streamed(two);
    assert.deepEqual(second[0], { event: 'status', phase: 'queued', ahead: 1 });
    assert.deepEqual(second.at(-1), { event: 'done', text: 'x'.repeat(200) });
    // The first was stopped part way (its turn is kept as stopped, with what it had written), the second ran whole.
    const events = await import('../src/app/api/tasks/files/events/route');
    const log = (await (await events.GET(request('GET', `/api/tasks/files/events?id=${TASK}&block=exam&after=0`))).json()).data.events as PageEvent[];
    const [first, done] = log.map((e) => e.data as { ask: string; chars: number; stopped?: boolean });
    assert.equal(first!.ask, 'long one');
    assert.equal(first!.stopped, true);
    assert.ok(first!.chars < 200, String(first!.chars));
    assert.deepEqual([done!.ask, done!.chars, done!.stopped], ['second', 200, undefined]);
  });
});
