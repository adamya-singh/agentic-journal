import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PROGRESS_LINE_MAX } from '@/lib/task-progress';
import { mergedInto } from '../merge/store';
import { progressNotes, readTaskProgress, recordTaskProgress } from './record';
import { noteChatProgress } from '../work/actions';
import { listingIdOf } from '@/lib/interviews/thread';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { proposeHappened } from '../../jobs/thread/happened';
import { advanceThread, stepOfPost } from '../../jobs/thread/advance';
import { nextLine, type FinishResult } from '../steps/finish';
import { finishTask } from '../steps/task';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// OpenClaw records what it did for a task here (an email it sent, a form it submitted, what comes next and who the
// task now waits on). It lands in the task's own notes under "## Progress", so the brief and the workspace show it,
// and the changed notes have the brief filled again. Only the notes change: never the task's text, date or state.
// A "Waiting on" also has the task worker watch for the reply (an empty one stops that).
// "happened" says a dated thing took place (the interview was held, the form went in). OpenClaw never completes
// anything with it. On a step of a job's thread, Adamya is asked, and his yes marks that step done at the time
// it ended. On any other task it means his part is finished: with a "Waiting on", the task shows as waiting.
// "stepDone" is for a task OpenClaw can show is finished (a confirmation email, a confirmation page, the file): it is
// completed at once, without asking, and what follows it is set in the same go (tasks/steps/finish.ts). "nextStep" is
// a dated step, made as a task with its day and time; "waitingOn" is a wait on someone outside; "nothingFollows" says
// nothing does; none of the three is not known yet. With happened, his yes sets the step or the wait instead.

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
  nothingFollows: z.boolean().optional(),
});
const SHAPE = 'Send { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone?, stepDone?: { taskId?, at?, proof }, nextStep?: { text, dueDate: "YYYY-MM-DD", dueTimeStart?: "HH:MM", dueTimeEnd?: "HH:MM", kind?: interview | assessment | other }, nothingFollows?: true }; did, next and waitingOn are one line each, times are New York time.';

/**
 * POST /api/tasks/progress { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone?, stepDone?, nextStep?, nothingFollows? }
 * → { listType, notesMarkdown, asked, advanced }.
 * `asked` is the question Adamya was asked (a step of a job's thread took place), null when nothing was asked.
 * `advanced` is { doneTaskId, nextTaskId, waitingOn? } when stepDone was taken (nextTaskId null without a nextStep),
 * else null. A task that is no step of a job stays open while it waits: doneTaskId is null then.
 * A job's thread can be named by a step's id or by its own ("job-<listingId>"): both lead to the same result.
 */
export async function POST(request: NextRequest) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: SHAPE }, { status: 400 });
  const { did, next, waitingOn, happened, partDone, stepDone, nextStep, nothingFollows } = parsed.data;
  // A chat begun in a task that was since merged into another still names the old task: it leads to the merged one.
  // A step of a job's thread leads to the thread: what was done for a round is the job's progress. The thread's
  // own id (its workspace chat posts with it) leads to the thread too.
  const asked = mergedInto(parsed.data.taskId);
  const threadId = adoptedThreadOf(asked);
  // Refused before anything is written, so a corrected call does not record the progress twice.
  const refused = (error: string) => NextResponse.json({ success: false, error }, { status: 400 });
  if (nextStep && !stepDone && !(happened && threadId)) {
    return refused(threadId
      ? '"nextStep" goes with "stepDone" (the step is finished and you can name the proof) or with "happened" (Adamya is asked, and his yes makes the next step). Nothing was recorded: send it again with one of them.'
      : '"nextStep" goes with "stepDone" (the task is finished and you can name the proof). Nothing was recorded: send it again with that, or without "nextStep".');
  }
  if (nothingFollows && !stepDone) return refused('"nothingFollows" goes with "stepDone": it says nothing follows the finished step. Nothing was recorded.');
  if (stepDone && !stepDone.proof) {
    return refused(`"stepDone" needs its "proof": one line saying what shows it is finished (a confirmation email and its subject, a confirmation page, the file). Nothing was recorded. Without proof, ${threadId ? 'send "happened" instead and Adamya is asked' : 'send only the progress: the task stays open for Adamya to finish'}.`);
  }
  if (stepDone && [nextStep, waitingOn, nothingFollows].filter(Boolean).length > 1) {
    return refused('One thing follows a finished step: "nextStep" (it has a date), "waitingOn" (someone outside has to act first) or "nothingFollows". Nothing was recorded: send it again with one of them.');
  }
  if (stepDone?.taskId && !threadId && mergedInto(stepDone.taskId) !== asked) {
    return refused(`"stepDone" names ${stepDone.taskId}, but this is posted for ${asked}. Nothing was recorded: post it with the finished task as "taskId".`);
  }
  const taskId = threadId ?? asked;
  // The step it was said from: the one posted with, or none when the thread's own chat posted.
  const step = threadId && asked !== threadId ? asked : undefined;
  const record = () => {
    const written = recordTaskProgress(taskId, { did, next, waitingOn });
    if (!written) return null;
    try {
      noteChatProgress(taskId, waitingOn, new Date(), partDone === true || (!!happened && !threadId), step);
    } catch (error) {
      // The notes are written; a watch that could not be set must not turn that into an error.
      console.error('Task work: progress could not set waiting:', error);
    }
    return written;
  };
  const gone = () => NextResponse.json({ success: false, error: `No open task has the id ${taskId}.` }, { status: 404 });

  // With proof the step is finished now; without it he is asked. stepDone wins over a happened sent beside it.
  if (stepDone) {
    let result: FinishResult;
    try {
      result = await finish();
    } catch (error) {
      console.error('Task work: progress could not finish the step:', error);
      result = { ok: false, error: 'The Journal could not finish the step.', status: 500 };
    }
    if (!result.ok) {
      if (!result.recorded && !record() && !result.done) return gone();
      if (result.done) return NextResponse.json({ success: false, done: true, error: result.error }, { status: result.status });
      return NextResponse.json({ success: false, error: `The progress was recorded, but the step was not moved on. ${result.error}` }, { status: result.status === 500 ? 500 : 400 });
    }
    // Said again, or a new time for the next step: what was done is still worth its line, once.
    const written = result.progress
      ?? (readTaskProgress(taskId).log.at(-1)?.endsWith(did) ? null : recordTaskProgress(taskId, { did, ...(nextStep ? { next: nextLine(nextStep) } : {}) }));
    return NextResponse.json({ success: true, data: {
      ...(written ?? progressNotes(taskId)), asked: null,
      advanced: { doneTaskId: result.stillOpen ? null : result.doneTaskId, nextTaskId: result.nextTaskId ?? null, ...(result.waitingOn ? { waitingOn: result.waitingOn } : {}) },
    } });
  }

  const written = record();
  if (!written) return gone();
  let asking: ReturnType<typeof proposeHappened> | undefined;
  if (happened && threadId) {
    try {
      asking = proposeHappened({ asked, threadId, happened, ...(nextStep ? { next: nextStep } : waitingOn ? { waitingOn } : {}) });
    } catch (error) {
      console.error('Task work: progress could not ask whether the step took place:', error);
      asking = { ok: false, error: 'The Journal could not record the question.' };
    }
  }
  if (asking && !asking.ok) return NextResponse.json({ success: false, error: `The progress was recorded, but not that a step took place, and Adamya was not asked. ${asking.error}` }, { status: 400 });
  return NextResponse.json({ success: true, data: { ...written, asked: asking?.ok ? asking.text : null, advanced: null } });

  async function finish(): Promise<FinishResult> {
    const { at, proof } = stepDone!;
    const said = { did, ...(next ? { next } : {}) };
    // An empty "waitingOn" says the wait is over, whatever follows the step.
    if (waitingOn === '') noteChatProgress(taskId, waitingOn);
    const rest = waitingOn ? { kind: 'wait' as const, on: waitingOn } : nothingFollows ? { kind: 'nothing' as const } : undefined;
    if (!threadId) {
      const follows = nextStep ? { ...nextStep, kind: 'step' as const } : rest;
      return finishTask({ taskId, at, evidence: proof, by: 'openclaw', ...(follows ? { next: follows } : {}) }, new Date(), { said });
    }
    const named = stepOfPost(asked, threadId, stepDone!.taskId);
    if ('error' in named) return { ok: false, error: named.error, status: 400 };
    const follows = nextStep ?? rest;
    return advanceThread({ listingId: listingIdOf(threadId)!, done: { taskId: named.taskId, at, proof }, ...(follows ? { next: follows } : {}), by: 'openclaw' }, new Date(), { said });
  }
}
