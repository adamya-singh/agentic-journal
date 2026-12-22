import { NextRequest, NextResponse } from 'next/server';
import { listingIdOf } from '@/lib/interviews/thread';
import { AnswerSchema, answerTaskWork, workId } from '../actions';
import { readTaskWorkFile } from '../store';
import { applyDoneAt, type DoneReceipt } from '../../done-at/apply';
import { isMeetingStep, openStep, recordInterviewCompleted } from '../../../jobs/thread/happened';
import { advanceThread } from '../../../jobs/thread/advance';
import { readJobApplicationsStore } from '../../../jobs/application-store-utils';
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
 * the step ended, and the answer carries the receipt that undoes it (POST /api/tasks/done-at/undo). When OpenClaw
 * named the next step with it (item.step.next), or who the job waits on now (item.step.waitingOn), the same yes sets
 * that too (jobs/thread/advance.ts) and the answer carries `advanced: { doneTaskId, nextTaskId }`: that move is undone with POST /api/jobs/thread/advance/undo.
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
    let advanced: { doneTaskId: string; nextTaskId: string | null } | undefined;
    const listingId = listingIdOf(taskId);
    // The wait was set when he was asked: his yes keeps the one that stands now, and none if it has ended since.
    const follows = item?.step?.next ?? (item?.step?.waitingOn && record?.waiting ? { kind: 'wait' as const, on: record.waiting.on } : undefined);
    if (item?.step && follows && listingId && item.status === 'pending' && parsed.data.decision === 'approve') {
      // One press: the step is done and what follows it stands. A refusal leaves the question open.
      const result = await advanceThread({
        listingId, done: { taskId: item.step.taskId, at: item.step.completedAt, proof: 'Adamya confirmed it took place' }, next: follows, by: 'adamya',
      }, new Date(), { answering: item.id });
      if (!result.ok) {
        return NextResponse.json({ success: false, error: result.error, ...(result.openSubtasks ? { openSubtasks: result.openSubtasks } : {}) }, { status: result.status });
      }
      receipt = result.receipt;
      advanced = { doneTaskId: result.doneTaskId, nextTaskId: result.nextTaskId ?? null };
    } else if (item?.step && item.status === 'pending' && parsed.data.decision === 'approve') {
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
          // Booking a time is not holding the interview: only the meeting itself being over records it.
          if (listingId && isMeetingStep(readJobApplicationsStore().applications[listingId], step.task)) {
            recordInterviewCompleted(listingId, step.task.id, result.receipt.completedAt);
          }
        }
      }
    }
    const data = { ...answerTaskWork(parsed.data), ...(receipt ? { receipt } : {}), ...(advanced ? { advanced } : {}) };
    // His last answer sent the task back to the worker: wake it now. Never throws.
    if (data.record.status === 'queued') void wakeTaskWorker();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return taskWorkErrorResponse(error, 'record the answer');
  }
}
