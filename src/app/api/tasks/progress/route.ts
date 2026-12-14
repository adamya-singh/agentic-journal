import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PROGRESS_LINE_MAX } from '@/lib/task-progress';
import { mergedInto } from '../merge/store';
import { recordTaskProgress } from './record';
import { noteChatProgress } from '../work/actions';
import { listingIdOf } from '@/lib/interviews/thread';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { proposeHappened } from '../../jobs/thread/happened';
import { advanceThread, stepOfPost, type AdvanceResult } from '../../jobs/thread/advance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// OpenClaw records what it did for a task here (an email it sent, a form it submitted, what comes next and who the
// task now waits on). It lands in the task's own notes under "## Progress", so the brief and the workspace show it,
// and the changed notes have the brief filled again. Only the notes change: never the task's text, date or state.
// A "Waiting on" also has the task worker watch for the reply (an empty one stops that).
// "happened" says a dated thing took place (the interview was held, the form went in). OpenClaw never completes
// anything with it. On a step of a job's thread, Adamya is asked, and his yes marks that step done at the time
// it ended. On any other task it means his part is finished: with a "Waiting on", the task shows as waiting.
// "stepDone" is for a step of a job's thread that OpenClaw can show is finished (the employer's confirmation email,
// a confirmation page): the step is completed at once, without asking (jobs/thread/advance.ts). "nextStep" names the
// next dated step, which is made as a task with its day and time: with stepDone right away, with happened by his yes.

const line = z.string().trim().max(PROGRESS_LINE_MAX);
// "partDone" (with a "waitingOn") says his part is finished and only that wait is left: the task (on a job's thread,
// the step it was said from, else each of its steps) then shows as waiting, not as something to do.
const stepId = z.string().min(1).max(200);
const BodySchema = z.object({
  taskId: stepId, did: line.min(1), next: line.optional(), waitingOn: line.optional(),
  happened: z.object({ taskId: stepId.optional(), at: z.string().datetime({ offset: true }).optional() }).optional(),
  partDone: z.boolean().optional(),
  stepDone: z.object({ taskId: stepId.optional(), at: z.string().datetime({ offset: true }).optional(), proof: z.string().trim().max(300) }).optional(),
  nextStep: z.object({
    text: z.string().trim().min(1).max(200), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueTimeStart: z.string().regex(/^\d{2}:\d{2}$/).optional(), dueTimeEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    kind: z.enum(['interview', 'assessment', 'other']).optional(),
  }).optional(),
});
const SHAPE = 'Send { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone?, stepDone?: { taskId?, at?, proof }, nextStep?: { text, dueDate: "YYYY-MM-DD", dueTimeStart?: "HH:MM", dueTimeEnd?: "HH:MM", kind?: interview | assessment | other } }; did, next and waitingOn are one line each, times are New York time.';

/**
 * POST /api/tasks/progress { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone?, stepDone?, nextStep? }
 * → { listType, notesMarkdown, asked, advanced }.
 * `asked` is the question Adamya was asked (a step of a job's thread took place), null when nothing was asked.
 * `advanced` is { doneTaskId, nextTaskId } when stepDone completed a step (nextTaskId null without a nextStep), else null.
 * A job's thread can be named by a step's id or by its own ("job-<listingId>"): both lead to the same result.
 */
export async function POST(request: NextRequest) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: SHAPE }, { status: 400 });
  const { did, next, waitingOn, happened, partDone, stepDone, nextStep } = parsed.data;
  // A chat begun in a task that was since merged into another still names the old task: it leads to the merged one.
  // A step of a job's thread leads to the thread: what was done for a round is the job's progress. The thread's
  // own id (its workspace chat posts with it) leads to the thread too.
  const asked = mergedInto(parsed.data.taskId);
  const threadId = adoptedThreadOf(asked);
  // Refused before anything is written, so a corrected call does not record the progress twice.
  if ((stepDone || nextStep) && !threadId) {
    return NextResponse.json({ success: false, error: `"stepDone" and "nextStep" are only for a step of a job's thread, and ${asked} is not one. Nothing was recorded: send the progress without them (with "happened" when a dated thing took place).` }, { status: 400 });
  }
  if (nextStep && !stepDone && !happened) {
    return NextResponse.json({ success: false, error: '"nextStep" goes with "stepDone" (the step is finished and you can name the proof) or with "happened" (Adamya is asked, and his yes makes the next step). Nothing was recorded: send it again with one of them.' }, { status: 400 });
  }
  if (stepDone && !stepDone.proof) {
    return NextResponse.json({ success: false, error: '"stepDone" needs its "proof": one line saying what shows the step is finished (the employer’s confirmation email and its subject, a confirmation page). Nothing was recorded. Without proof, send "happened" instead and Adamya is asked.' }, { status: 400 });
  }
  const taskId = threadId ?? asked;
  const written = recordTaskProgress(taskId, { did, next, waitingOn });
  if (!written) return NextResponse.json({ success: false, error: `No open task has the id ${taskId}.` }, { status: 404 });
  // The step it was said from: the one posted with, or none when the thread's own chat posted.
  const step = threadId && asked !== threadId ? asked : undefined;
  try {
    noteChatProgress(taskId, waitingOn, new Date(), partDone === true || (!!happened && !threadId), step);
  } catch (error) {
    // The notes are written; a watch that could not be set must not turn that into an error.
    console.error('Task work: progress could not set waiting:', error);
  }
  // With proof the step is finished now; without it he is asked. stepDone wins over a happened sent beside it.
  let advanced: AdvanceResult | undefined;
  if (stepDone && threadId) {
    try {
      const step = stepOfPost(asked, threadId, stepDone.taskId);
      advanced = 'error' in step
        ? { ok: false, error: step.error, status: 400 }
        : await advanceThread({ listingId: listingIdOf(threadId)!, done: { taskId: step.taskId, at: stepDone.at, proof: stepDone.proof }, ...(nextStep ? { next: nextStep } : {}), by: 'openclaw' });
    } catch (error) {
      console.error('Task work: progress could not finish the step:', error);
      advanced = { ok: false, error: 'The Journal could not finish the step.', status: 500 };
    }
  }
  if (advanced && !advanced.ok) {
    return NextResponse.json({ success: false, error: `The progress was recorded, but the step was not finished and no next step was made. ${advanced.error}` }, { status: advanced.status === 500 ? 500 : 400 });
  }
  let asking: ReturnType<typeof proposeHappened> | undefined;
  if (happened && threadId && !stepDone) {
    try {
      asking = proposeHappened({ asked, threadId, happened, ...(nextStep ? { next: nextStep } : {}) });
    } catch (error) {
      console.error('Task work: progress could not ask whether the step took place:', error);
      asking = { ok: false, error: 'The Journal could not record the question.' };
    }
  }
  if (asking && !asking.ok) return NextResponse.json({ success: false, error: `The progress was recorded, but not that a step took place, and Adamya was not asked. ${asking.error}` }, { status: 400 });
  return NextResponse.json({ success: true, data: {
    ...written, asked: asking?.ok ? asking.text : null,
    advanced: advanced?.ok ? { doneTaskId: advanced.doneTaskId, nextTaskId: advanced.nextTaskId ?? null } : null,
  } });
}
