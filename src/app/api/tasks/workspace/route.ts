import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { WORK_BODY_MAX } from '@/lib/hook-work';
import { fromThisApp } from '@/lib/same-origin';
import { fileKind } from '@/lib/task-files';
import { PAGE_STATE_MAX, pageStateValue } from '@/lib/task-page';
import { applyWorkspaceOp } from '@/lib/task-workspace';
import { writePageState } from '../files/state/store';
import { mergedInto } from '../merge/store';
import { changePastedTabs } from '../workspace-tabs/store';
import { loadWorkspace, peekWorkspace, writeWorkspaceBlocks } from './load';
import { workspaceRef } from '../brief/build';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A task's workspace for OpenClaw, working from a chat in that workspace: what the Work tab holds and which web
// tabs there are, and the changes it may make to them (lib/task-workspace.ts). What it writes is the same copy he
// works in, and the open page shows it within a few seconds. Nothing leaves the Journal from here. Asked from a
// browser, only the Journal's own pages may read or change it: not another site, and not a page OpenClaw made
// running in a tab (lib/task-page.ts). OpenClaw's curl sends no browser's headers and is let through.

const taskId = z.string().min(1).max(200);
const BodySchema = z.discriminatedUnion('action', [
  z.object({ taskId, action: z.literal('write'), blocks: z.array(z.unknown()) }),
  z.object({ taskId, action: z.literal('block'), block: z.record(z.string(), z.unknown()) }),
  z.object({ taskId, action: z.literal('remove-block'), id: z.string().min(1).max(60) }),
  z.object({ taskId, action: z.literal('open-tab'), url: z.string().trim().min(1).max(2000) }),
  z.object({ taskId, action: z.literal('close-tab'), url: z.string().trim().min(1).max(2000) }),
  z.object({ taskId, action: z.literal('page-state'), id: z.string().min(1).max(60), state: z.unknown() }),
]);
const HOW = 'Send { taskId, action: "write", blocks } | { taskId, action: "block", block } | { taskId, action: "remove-block", id } | { taskId, action: "open-tab" | "close-tab", url } | { taskId, action: "page-state", id, state }.';
const BODY_MAX = Math.max(WORK_BODY_MAX * 2, PAGE_STATE_MAX + 4096);

/**
 * GET /api/tasks/workspace?id=<taskId>          the workspace as it stands: { taskId, title, work, tabs, pages }
 * GET /api/tasks/workspace?id=<taskId>&peek=1   { rev, tabs }: enough for the open page to know it was changed
 */
export async function GET(request: NextRequest) {
  if (!fromThisApp(request.headers)) return NextResponse.json({ success: false, error: 'Only the Journal’s own pages may read a workspace.' }, { status: 403 });
  const asked = request.nextUrl.searchParams.get('id');
  if (!asked) return NextResponse.json({ success: false, error: 'Missing id' }, { status: 400 });
  // A chat begun in a task that was since merged into another still names the old task: it leads to the merged one.
  const id = mergedInto(asked);
  try {
    if (request.nextUrl.searchParams.has('peek')) return NextResponse.json({ success: true, data: peekWorkspace(id) }, { headers: { 'Cache-Control': 'no-store' } });
    const loaded = loadWorkspace(id);
    if (!loaded) return NextResponse.json({ success: false, error: `No open task has the id ${id}.` }, { status: 404 });
    return NextResponse.json({ success: true, data: loaded.view }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('workspace: could not read:', error);
    return NextResponse.json({ success: false, error: 'The workspace could not be read.' }, { status: 500 });
  }
}

/** POST /api/tasks/workspace: one change to the workspace → { ...the workspace after it, problems } */
export async function POST(request: NextRequest) {
  if (!fromThisApp(request.headers)) return NextResponse.json({ success: false, error: 'Only the Journal’s own pages may change a workspace.' }, { status: 403 });
  const raw = await request.text().catch(() => '');
  if (raw.length > BODY_MAX) return NextResponse.json({ success: false, error: `The body is over ${BODY_MAX} characters.` }, { status: 400 });
  let json: unknown = null;
  try { json = JSON.parse(raw); } catch { return NextResponse.json({ success: false, error: `The body is not JSON. ${HOW}` }, { status: 400 }); }
  const parsed = BodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ success: false, error: HOW }, { status: 400 });
  const body = { ...parsed.data, taskId: mergedInto(parsed.data.taskId) };
  try {
    // A finished step of a job's thread can still be read (loadWorkspace), but it is never written to.
    const loaded = workspaceRef(body.taskId) ? loadWorkspace(body.taskId) : null;
    if (!loaded) return NextResponse.json({ success: false, error: `No open task has the id ${body.taskId}.` }, { status: 404 });
    let problems: string[] = [];
    if (body.action === 'page-state') {
      // What he filled in on a page, written by OpenClaw (marks on an exam, a reset he asked for). The open page
      // notices within a few seconds and hands it to the page.
      const block = loaded.view.work?.blocks.find((each) => each.id === body.id);
      if (block?.kind !== 'file' || fileKind(block.path) !== 'page') {
        const pages = loaded.view.pages.map((page) => page.block);
        return NextResponse.json({ success: false, error: `No page (a file block of an .html file) has the id ${JSON.stringify(body.id)}. The pages are: ${pages.join(', ') || 'none'}.` }, { status: 400 });
      }
      if (!('state' in (json as object))) return NextResponse.json({ success: false, error: '"state" is missing: send the whole state, or null to clear it.' }, { status: 400 });
      const read = pageStateValue(body.state);
      if ('error' in read) return NextResponse.json({ success: false, error: read.error }, { status: 400 });
      writePageState(body.taskId, block.id, read.value, 'openclaw');
    } else if (body.action === 'open-tab' || body.action === 'close-tab') {
      if (changePastedTabs(body.taskId, body.action === 'open-tab' ? 'add' : 'remove', body.url) === null) {
        return NextResponse.json({ success: false, error: 'That is not a web address (http or https).' }, { status: 400 });
      }
    } else {
      const changed = applyWorkspaceOp(loaded.view.work?.blocks ?? [], body);
      if ('error' in changed) return NextResponse.json({ success: false, error: changed.error, problems: changed.problems }, { status: 400 });
      writeWorkspaceBlocks(body.taskId, changed.blocks);
      problems = changed.problems;
    }
    return NextResponse.json({ success: true, data: { ...loadWorkspace(body.taskId)?.view, problems } });
  } catch (error) {
    console.error('workspace: could not change:', error);
    return NextResponse.json({ success: false, error: 'The workspace could not be changed.' }, { status: 500 });
  }
}
