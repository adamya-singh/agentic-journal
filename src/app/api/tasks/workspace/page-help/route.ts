import { NextRequest, NextResponse } from 'next/server';
import { journalSelfOrigin } from '@/lib/same-origin';
import { pageContract } from '@/lib/task-page';
import { mergedInto } from '../../merge/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// How OpenClaw makes a page for him (an .html file run in a tab of a task's workspace, lib/task-page.ts), read by a
// chat before it writes one. Plain text: it is read with curl.

/** GET /api/tasks/workspace/page-help[?id=<taskId>]   the rules, with the task's id filled in when given */
export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get('id');
  const taskId = asked ? mergedInto(asked.slice(0, 200)) : undefined;
  return new NextResponse(pageContract(journalSelfOrigin(request.headers.get('host')), taskId), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
