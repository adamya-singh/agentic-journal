import { NextRequest, NextResponse } from 'next/server';
import { fromThisApp } from '@/lib/same-origin';
import { fileKind } from '@/lib/task-files';
import { PAGE_STATE_MAX, pageStateValue } from '@/lib/task-page';
import { PAGE_LAYOUT_MAX, readPageLayout } from '@/lib/task-page-live';
import { mergedInto } from '../../merge/store';
import { fileBlockOf } from '../store';
import { readPageLayoutOf, readPageState, writePageLayout, writePageState } from './store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// What he fills in on a page OpenClaw made (a `file` block of an .html file, lib/task-page.ts), for the Journal's
// own page that runs it: read when the tab opens, saved as he works. Only this app's own pages may ask, and only
// for a block of the task that is a page: the page itself (an opaque origin, with no way to send a request) never
// reaches this. OpenClaw writes it through POST /api/tasks/workspace (action "page-state").

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } });
const ok = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });

/** The task (as it is now, after a merge) and its page block, or why not. */
function pageOf(request: NextRequest): { taskId: string; block: string } | NextResponse {
  if (!fromThisApp(request.headers)) return fail(403, 'Only the Journal’s own pages may read or save a page’s state.');
  const params = request.nextUrl.searchParams;
  const asked = params.get('id');
  const block = params.get('block');
  if (!asked || !block) return fail(400, 'Missing id or block.');
  const taskId = mergedInto(asked);
  const found = fileBlockOf(taskId, block);
  if (!found || fileKind(found.path) !== 'page') return fail(404, 'This task has no page with that block id.');
  return { taskId, block };
}

/**
 * GET /api/tasks/files/state?id=<taskId>&block=<blockId>   → { value, at, rev, by } (value null, rev 0 when nothing yet),
 *                                                             and `layout` when he has arranged the page's boxes
 */
export async function GET(request: NextRequest) {
  try {
    const page = pageOf(request);
    if (page instanceof NextResponse) return page;
    const layout = readPageLayoutOf(page.taskId, page.block);
    return ok({ ...(readPageState(page.taskId, page.block) ?? { value: null, at: null, rev: 0, by: null }), ...(layout ? { layout } : {}) });
  } catch (error) {
    console.error('page state: could not read:', error);
    return fail(500, 'The page’s state could not be read.');
  }
}

/**
 * PUT /api/tasks/files/state?id=<taskId>&block=<blockId>              { value } → { value, at, rev, by } as saved
 * PUT /api/tasks/files/state?id=<taskId>&block=<blockId>&part=layout  { layout } → { layout } as kept (null forgets it)
 */
export async function PUT(request: NextRequest) {
  try {
    const page = pageOf(request);
    if (page instanceof NextResponse) return page;
    const raw = await request.text().catch(() => '');
    if (request.nextUrl.searchParams.get('part') === 'layout') {
      if (raw.length > PAGE_LAYOUT_MAX + 1024) return fail(413, `The layout is over ${PAGE_LAYOUT_MAX / 1024} KB of JSON.`);
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return fail(400, 'Send { layout }: the arrangement of the boxes, or null.'); }
      if (!body || typeof body !== 'object' || !('layout' in body)) return fail(400, 'Send { layout }: the arrangement of the boxes, or null.');
      const layout = readPageLayout((body as { layout: unknown }).layout);
      writePageLayout(page.taskId, page.block, layout);
      return ok({ layout });
    }
    if (raw.length > PAGE_STATE_MAX + 1024) return fail(413, `The state is over ${PAGE_STATE_MAX / 1024} KB of JSON.`);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return fail(400, 'Send { value }: any JSON.'); }
    if (!body || typeof body !== 'object' || !('value' in body)) return fail(400, 'Send { value }: any JSON.');
    const read = pageStateValue((body as { value: unknown }).value);
    if ('error' in read) return fail(413, read.error);
    return ok(writePageState(page.taskId, page.block, read.value, 'you'));
  } catch (error) {
    console.error('page state: could not save:', error);
    return fail(500, 'The page’s state could not be saved.');
  }
}
