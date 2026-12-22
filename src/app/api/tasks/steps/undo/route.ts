import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { undoTask } from '../task';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({ taskId: z.string().min(1).max(200) });

/**
 * POST /api/tasks/steps/undo { taskId } → { reopenedTaskId: string | null, removedTaskId: string | null, keptTaskId?, kept? }
 * Takes back the last move of a task that is no step of a job (tasks/steps/task.ts): the finished task is open again,
 * or waits no more, and the task it led to is removed with its stop, unless it was changed since: then it stays, and
 * `kept` says so. 409 once that next task is done, or the finished one was opened again by hand. A job's move is
 * taken back with POST /api/jobs/thread/advance/undo.
 */
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'Send { taskId }.' }, { status: 400 });
  try {
    const result = undoTask(parsed.data.taskId);
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, data: { reopenedTaskId: result.reopenedTaskId ?? null, removedTaskId: result.removedTaskId ?? null, ...(result.keptTaskId ? { keptTaskId: result.keptTaskId, kept: result.kept } : {}) } });
  } catch (error) {
    console.error('Unable to take the finished task back:', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'That did not run' }, { status: 500 });
  }
}
