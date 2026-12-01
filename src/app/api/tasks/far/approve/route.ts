import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { approveTask, FarSideError } from '@/lib/far-side/store';
import { authorized } from '@/app/api/bugs-features/route-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({ taskId: z.string().trim().min(1).max(80) });

/**
 * POST /api/tasks/far/approve
 * { taskId }. Adamya approves a task OpenClaw added: it stops being OpenClaw's (it can no longer withdraw it) and
 * loses its "OpenClaw added this" mark. 404 when OpenClaw did not write the task.
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  try {
    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Say which task: { taskId }.' }, { status: 400 });
    const origin = approveTask(parsed.data.taskId);
    if (!origin) return NextResponse.json({ success: false, error: 'OpenClaw did not add that task.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (e) {
    const status = e instanceof FarSideError ? e.status : e instanceof SyntaxError ? 400 : 500;
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'Could not approve that task.' }, { status });
  }
}
