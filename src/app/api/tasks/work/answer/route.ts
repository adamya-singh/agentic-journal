import { NextRequest, NextResponse } from 'next/server';
import { listingIdOf } from '@/lib/interviews/thread';
import { AnswerSchema, answerTaskWork, workId } from '../actions';
import { readTaskWorkFile } from '../store';
import { applyDoneAt, type DoneReceipt } from '../../done-at/apply';
import { openStep, recordInterviewCompleted } from '../../../jobs/thread/happened';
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
 * the step ended, and the answer carries the receipt that undoes it (POST /api/tasks/done-at/undo).
 */
export async function POST(request: NextRequest) {
  const parsed = AnswerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Send { taskId, itemId, decision: approve | decline | answer, answer?, editedDetail? }.' }, { status: 400 });
  }
  try {
    // A step of a job's thread that took place: its task is completed first, so a refusal leaves the question open.
    const taskId = workId(parsed.data.taskId);
    const item = readTaskWorkFile().records[taskId]?.items.find((one) => one.id === parsed.data.itemId);
    let receipt: DoneReceipt | undefined;
    if (item?.step && item.status === 'pending' && parsed.data.decision === 'approve') {
      const step = openStep(item.step.taskId);
      // Already done by hand (its own Done): the yes only answers the question.
      if (step) {
        const completedAt = new Date(Math.min(Date.parse(item.step.completedAt) || Date.now(), Date.now()));
        const result = applyDoneAt({ taskId: step.task.id, listType: step.listType, completedAt });
        if (result.status === 'blocked') {
          return NextResponse.json({ success: false, error: 'That step has open subtasks: finish or remove them first.', openSubtasks: result.openSubtasks }, { status: 409 });
        }
        if (result.status === 'done') {
          receipt = result.receipt;
          const listingId = listingIdOf(taskId);
          if (listingId) recordInterviewCompleted(listingId, step.task.id, result.receipt.completedAt);
        }
      }
    }
    const data = { ...answerTaskWork(parsed.data), ...(receipt ? { receipt } : {}) };
    // His last answer sent the task back to the worker: wake it now. Never throws.
    if (data.record.status === 'queued') void wakeTaskWorker();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return taskWorkErrorResponse(error, 'record the answer');
  }
}
