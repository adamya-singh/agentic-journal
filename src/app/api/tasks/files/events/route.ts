import { NextRequest, NextResponse } from 'next/server';
import { eventsAfter, eventTime, PAGE_EVENTS_PER_POST, PAGE_TELL_DATA_MAX, readTellEvent } from '@/lib/task-page-live';
import { fail, pageOf } from '../page-of';
import { appendPageEvents, readPageEvents } from './store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// What he does on a page OpenClaw made, as the page tells it (journal.tell): the page's tab gathers the events and
// posts them here together; a reader asks for the ones after its cursor. Nothing here wakes OpenClaw: its live
// session and the task's chats read what is new when they next speak.

const BODY_MAX = PAGE_EVENTS_PER_POST * (PAGE_TELL_DATA_MAX + 200) + 1024;
const ok = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });

/** POST /api/tasks/files/events  { id: taskId, block, events: [{ type, data, at }] } → { last, kept } */
export async function POST(request: NextRequest) {
  try {
    const raw = await request.text().catch(() => '');
    if (raw.length > BODY_MAX) return fail(413, `At most ${PAGE_EVENTS_PER_POST} events of at most ${PAGE_TELL_DATA_MAX / 1024} KB each at once.`);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return fail(400, 'Send { id, block, events: [{ type, data, at }] }.'); }
    const page = pageOf(request, body?.id, body?.block);
    if (page instanceof NextResponse) return page;
    if (!Array.isArray(body.events) || body.events.length > PAGE_EVENTS_PER_POST) return fail(400, `Send { id, block, events }, at most ${PAGE_EVENTS_PER_POST} events.`);
    const now = new Date();
    const events = body.events.flatMap((each) => {
      const read = readTellEvent(each);
      return read ? [{ ...read, at: eventTime((each as { at?: unknown }).at, now) }] : [];
    });
    const added = appendPageEvents(page.taskId, page.block, events);
    return ok({ last: added.length ? added[added.length - 1]!.seq : null, kept: added.length });
  } catch (error) {
    console.error('page events: could not keep:', error);
    return fail(500, 'The page’s events could not be kept.');
  }
}

/** GET /api/tasks/files/events?id=<taskId>&block=<blockId>&after=<seq> → { events, last } (last: the newest seq, 0 before the first) */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const page = pageOf(request, params.get('id'), params.get('block'));
    if (page instanceof NextResponse) return page;
    const after = Number(params.get('after') ?? 0);
    const log = readPageEvents(page.taskId, page.block);
    return ok({ events: eventsAfter(log, Number.isFinite(after) ? after : 0).events, last: log.length ? log[log.length - 1]!.seq : 0 });
  } catch (error) {
    console.error('page events: could not read:', error);
    return fail(500, 'The page’s events could not be read.');
  }
}
