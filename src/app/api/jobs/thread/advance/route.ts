import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorized } from '@/app/api/bugs-features/route-utils';
import { advanceThread, moveStep } from '../advance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dueDate is YYYY-MM-DD');
const time = z.string().regex(/^\d{2}:\d{2}$/, 'times are HH:MM');
const listingId = z.string().min(1).max(200);

const BodySchema = z.discriminatedUnion('action', [
  // Adamya moves his job on himself: this step is finished (what shows it), and the next one is on this day.
  z.object({
    action: z.literal('advance'), listingId,
    done: z.object({ taskId: z.string().min(1).max(200), at: z.string().datetime({ offset: true }).optional(), proof: z.string().trim().min(1).max(300) }),
    next: z.object({ text: z.string().trim().min(1).max(200), dueDate: day, dueTimeStart: time.optional(), dueTimeEnd: time.optional(), kind: z.enum(['interview', 'assessment', 'other']).optional() }).optional(),
  }),
  // An open step gets a new day or time (a reschedule).
  z.object({ action: z.literal('move'), listingId, taskId: z.string().min(1).max(200), dueDate: day, dueTimeStart: time.optional(), dueTimeEnd: time.optional() }),
]);

/**
 * POST /api/jobs/thread/advance
 *   { action: 'advance', listingId, done: { taskId, at?, proof }, next?: { text, dueDate, dueTimeStart?, dueTimeEnd?, kind? } }
 *     → { doneTaskId, nextTaskId: string | null, receipt: DoneReceipt | null, unchanged }   (advanceThread, by Adamya)
 *   { action: 'move', listingId, taskId, dueDate, dueTimeStart?, dueTimeEnd? } → { taskId }
 * Undo of the last advance: POST /api/jobs/thread/advance/undo.
 */
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ success: false, error: 'A same-origin request is required.' }, { status: 403 });
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.errors[0]?.message ?? 'Invalid request' }, { status: 400 });
  const input = parsed.data;
  try {
    if (input.action === 'move') {
      const moved = await moveStep(input.listingId, { taskId: input.taskId, dueDate: input.dueDate, dueTimeStart: input.dueTimeStart, dueTimeEnd: input.dueTimeEnd });
      return moved.ok ? NextResponse.json({ success: true, data: { taskId: moved.taskId } }) : NextResponse.json({ success: false, error: moved.error }, { status: moved.status });
    }
    const result = await advanceThread({ listingId: input.listingId, done: input.done, ...(input.next ? { next: input.next } : {}), by: 'adamya' });
    if (!result.ok) return NextResponse.json({ success: false, error: result.error, ...(result.openSubtasks ? { openSubtasks: result.openSubtasks } : {}) }, { status: result.status });
    return NextResponse.json({ success: true, data: { doneTaskId: result.doneTaskId, nextTaskId: result.nextTaskId ?? null, receipt: result.receipt ?? null, unchanged: result.unchanged === true } });
  } catch (error) {
    console.error('Unable to advance the job thread:', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'That did not run' }, { status: 500 });
  }
}
