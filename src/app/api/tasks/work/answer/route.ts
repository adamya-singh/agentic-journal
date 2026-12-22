import { NextRequest, NextResponse } from 'next/server';
import { listingIdOf } from '@/lib/interviews/thread';
import { AnswerSchema, answerTaskWork, workId } from '../actions';
import { readTaskWorkFile } from '../store';
import type { DoneReceipt } from '../../done-at/apply';
import { openStep } from '../../steps/finish';
import { advanceThread } from '../../../jobs/thread/advance';
import { taskWorkErrorResponse } from '../errors';
import { wakeTaskWorker } from '../cron';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/tasks/work/answer { taskId, itemId, decision: 'approve' | 'decline' | 'answer', answer?, editedDetail? }
 * → { record, item, completeRequested }. Adamya's answer to one open item. When none are left the task goes back
 * to the worker, or rests if he declined everything. A yes to "Looks done" is only recorded (completeRequested):
 * the caller completes the task through the existing flow.
 * A yes to "this step took place" on a job's thread is different: the step's task is marked done here, at the time
 * the step ended (jobs/thread/advance.ts). When OpenClaw named the next step with it (item.step.next), or who the job
 * waits on now (item.step.waitingOn), the same yes sets that too. The answer carries `advanced: { doneTaskId,
 * nextTaskId }`, undone with POST /api/jobs/thread/advance/undo, and the receipt of the finished step.
 * Only a step that was the meeting itself records "interview completed"; finishing a booking step does not.
 */
export async function POST(request: NextRequest) {
  const parsed = AnswerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Send { taskId, itemId, decision: approve | decline | answer, answer?, editedDetail? }.' }, { status: 400 });
  }
  try {
    // A step of a job's thread that took place: its task is completed first, so a refusal leaves the question open.
    const taskId = workId(parsed.data.taskId);
    const record = readTaskWorkFile().records[taskId];
    const item = record?.items.find((one) => one.id === parsed.data.itemId);
    let receipt: DoneReceipt | undefined;
    let advanced: { doneTaskId: string; nextTaskId: string | null; waitDropped?: string } | undefined;
    const listingId = listingIdOf(taskId);
    // The wait was set when he was asked: his yes keeps the one that stands now, and none if it has ended since.
    const follows = item?.step?.next ?? (item?.step?.waitingOn && record?.waiting ? { kind: 'wait' as const, on: record.waiting.on } : undefined);
    const yes = item?.step && item.status === 'pending' && parsed.data.decision === 'approve' ? item.step : undefined;
    // One press: the step is done and what follows it stands. A refusal leaves the question open. A step already done by
    // hand (its own Done), with nothing named to follow it, leaves nothing to do: the yes only answers the question.
    if (yes && listingId && (follows || openStep(yes.taskId))) {
      const result = await advanceThread({
        listingId, done: { taskId: yes.taskId, at: yes.completedAt, proof: 'Adamya confirmed it took place' }, ...(follows ? { next: follows } : {}), by: 'adamya',
      }, new Date(), { answering: parsed.data.itemId });
      if (!result.ok) {
        return NextResponse.json({ success: false, error: result.error, ...(result.openSubtasks ? { openSubtasks: result.openSubtasks } : {}) }, { status: result.status });
      }
      receipt = result.receipt;
      advanced = { doneTaskId: result.doneTaskId, nextTaskId: result.nextTaskId ?? null, ...(result.waitDropped ? { waitDropped: result.waitDropped } : {}) };
    }
    const data = { ...answerTaskWork(parsed.data), ...(receipt ? { receipt } : {}), ...(advanced ? { advanced } : {}) };
    // His last answer sent the task back to the worker: wake it now. Never throws.
    if (data.record.status === 'queued') void wakeTaskWorker();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return taskWorkErrorResponse(error, 'record the answer');
  }
}
