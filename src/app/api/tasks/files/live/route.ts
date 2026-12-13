import fs from 'fs';
import { NextRequest, NextResponse } from 'next/server';
import { runLiveTurn } from '@/lib/openclaw-live';
import { fileName } from '@/lib/task-files';
import { PAGE_STATE_TOLD } from '@/lib/task-page';
import {
  eventsAfter, liveEvent, liveSessionKey, liveTurnMessage, PAGE_EVENTS_TOLD, PAGE_LIVE_ABOUT_MAX, PAGE_LIVE_ASK_MAX, PAGE_LIVE_PER_MINUTE,
  PAGE_LIVE_RUNNING_MAX, readLiveRequest, sseFrame, type LiveRequest, type LiveStreamEvent,
} from '@/lib/task-page-live';
import { appendPageEvents, readPageEvents } from '../events/store';
import { fail, pageOf, type PageRef } from '../page-of';
import { readPageState } from '../state/store';
import { findWorkspaceFile } from '../store';
import { readLiveSession, writeLiveSession } from './store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A live answer inside a page OpenClaw made (journal.live, lib/task-page-live.ts): asked by the page's tab on his
// press, answered as a stream (text/event-stream: status, delta, done or error) while OpenClaw writes it. One warm
// OpenClaw session per page, shown the page once (and again after a rewrite); each turn carries only what he did
// since the last one, his state when it changed, and the request. A page's turns run one at a time, since they
// share the session. Closing the request (Stop, the tab closed) stops the turn.

const BODY_MAX = PAGE_LIVE_ASK_MAX * 4 + PAGE_LIVE_ABOUT_MAX + 1024;

interface PageQueue { tail: Promise<void>; waiting: number; starts: number[] }
const shared = globalThis as typeof globalThis & { __pageLiveQueues?: Map<string, PageQueue> };
const queues: Map<string, PageQueue> = (shared.__pageLiveQueues ??= new Map());

/** POST /api/tasks/files/live  { id: taskId, block, ask, about } → the answer, streamed */
export async function POST(request: NextRequest) {
  const raw = await request.text().catch(() => '');
  if (raw.length > BODY_MAX) return fail(413, `journal.live: the ask is at most ${PAGE_LIVE_ASK_MAX} characters and about at most ${PAGE_LIVE_ABOUT_MAX / 1024} KB.`);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return fail(400, 'Send { id, block, ask, about }.'); }
  let page: PageRef | NextResponse;
  try { page = pageOf(request, body?.id, body?.block); } catch (error) {
    console.error('page live: could not find the page:', error);
    return fail(500, 'The page could not be found.');
  }
  if (page instanceof NextResponse) return page;
  const asked = readLiveRequest({ ask: body.ask, about: body.about });
  if ('error' in asked) return fail(400, asked.error);

  // The tab holds the same limits; here they hold for anything else that asks.
  const name = `${page.taskId}\u0000${page.block}`;
  const queue = queues.get(name) ?? { tail: Promise.resolve(), waiting: 0, starts: [] };
  queues.set(name, queue);
  const now = Date.now();
  queue.starts = queue.starts.filter((at) => now - at < 60_000);
  if (queue.waiting >= PAGE_LIVE_RUNNING_MAX) return fail(429, `journal.live: ${PAGE_LIVE_RUNNING_MAX} answers are already being written on this page.`);
  if (queue.starts.length >= PAGE_LIVE_PER_MINUTE) return fail(429, `journal.live: at most ${PAGE_LIVE_PER_MINUTE} a minute on a page.`);
  queue.starts.push(now);
  queue.waiting++;

  const stop = new AbortController();
  request.signal.addEventListener('abort', () => stop.abort(), { once: true });
  const encoder = new TextEncoder();
  let out: ReadableStreamDefaultController<Uint8Array> | null = null;
  const send = (event: LiveStreamEvent) => { try { out?.enqueue(encoder.encode(sseFrame(event))); } catch { out = null; } };
  const close = () => { try { out?.close(); } catch { /* already closed */ } out = null; };
  const ref = page;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller;
      // Something at once, so the answer's head goes out and the tab knows it was taken.
      controller.enqueue(encoder.encode(': taken\n\n'));
      // Behind the page's other turns: said, so its box shows it waits rather than hangs.
      const ahead = queue.waiting - 1;
      if (ahead > 0) send({ event: 'status', phase: 'queued', ahead });
      const mine = queue.tail.then(() => answer(ref, asked, stop.signal, send)).catch((error) => {
        console.error('page live: the turn failed:', error);
        send({ event: 'error', error: 'The Journal could not ask OpenClaw.' });
      }).finally(() => {
        queue.waiting--;
        close();
        if (queue.waiting === 0 && queue.tail === mine) queues.delete(name);
      });
      queue.tail = mine;
    },
    cancel() { out = null; stop.abort(); },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' },
  });
}

/** One turn, once the page's turns before it are over. */
async function answer(page: PageRef, asked: LiveRequest, signal: AbortSignal, send: (event: LiveStreamEvent) => void): Promise<void> {
  if (signal.aborted) return;
  const file = findWorkspaceFile(page.file.path);
  if (!file) { send({ event: 'error', error: 'The page’s file is not in OpenClaw’s workspace folder any more.' }); return; }
  const session = readLiveSession(page.taskId, page.block) ?? { primed: null, seen: 0, stateRev: null };
  const log = readPageEvents(page.taskId, page.block);
  const state = readPageState(page.taskId, page.block);
  const now = new Date();
  const message = liveTurnMessage({
    prime: session.primed === file.mtime ? null : { label: page.file.label || fileName(page.file.path), path: page.file.path, source: fs.readFileSync(file.abs, 'utf-8'), rewritten: session.primed !== null },
    // Its own earlier answers (the "live" events) are not news to it.
    events: eventsAfter(log.filter((event) => event.type !== 'live'), session.seen, PAGE_EVENTS_TOLD),
    state: state && state.rev !== session.stateRev ? state.value : undefined,
    stateTold: PAGE_STATE_TOLD,
    request: asked,
    now,
  });
  // The session has the message once OpenClaw started on it, even when the turn is stopped or fails after.
  let heard = false;
  let whole = '';
  let error: string | null = null;
  try {
    whole = await runLiveTurn({
      sessionKey: liveSessionKey(page.taskId, page.block),
      message,
      signal,
      onStatus: (phase) => { heard = true; send({ event: 'status', phase }); },
      onDelta: (text) => { heard = true; whole += text; send({ event: 'delta', text }); },
    });
    heard = true;
    send({ event: 'done', text: whole });
  } catch (err) {
    error = err instanceof Error && err.message ? err.message : 'OpenClaw could not answer.';
    if (!signal.aborted) send({ event: 'error', error });
  }
  if (!heard) return;
  // What was asked on the page goes in its log, so the task's chat knows of it too; the live session knows it already.
  appendPageEvents(page.taskId, page.block, [{ ...liveEvent(asked, whole.length, signal.aborted), at: new Date().toISOString() }]);
  writeLiveSession(page.taskId, page.block, { primed: file.mtime, seen: log.length ? log[log.length - 1]!.seq : session.seen, stateRev: state?.rev ?? null });
}
