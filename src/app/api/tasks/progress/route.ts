import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PROGRESS_LINE_MAX } from '@/lib/task-progress';
import { mergedInto } from '../merge/store';
import { recordTaskProgress } from './record';
import { noteChatProgress } from '../work/actions';
import { adoptedThreadOf } from '../../jobs/thread/load';
import { proposeHappened } from '../../jobs/thread/happened';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// OpenClaw records what it did for a task here (an email it sent, a form it submitted, what comes next and who the
// task now waits on). It lands in the task's own notes under "## Progress", so the brief and the workspace show it,
// and the changed notes have the brief filled again. Only the notes change: never the task's text, date or state.
// A "Waiting on" also has the task worker watch for the reply (an empty one stops that).
// "happened" says a dated thing took place (the interview was held, the form went in). OpenClaw never completes
// anything with it. On a step of a job's thread, Adamya is asked, and his yes marks that step done at the time
// it ended. On any other task it means his part is finished: with a "Waiting on", the task shows as waiting.

const line = z.string().trim().max(PROGRESS_LINE_MAX);
// "partDone" (with a "waitingOn") says his part is finished and only that wait is left: the task (on a job's thread,
// the step it was said from, else each of its steps) then shows as waiting, not as something to do.
const BodySchema = z.object({
  taskId: z.string().min(1).max(200), did: line.min(1), next: line.optional(), waitingOn: line.optional(),
  happened: z.object({ taskId: z.string().min(1).max(200).optional(), at: z.string().datetime({ offset: true }).optional() }).optional(),
  partDone: z.boolean().optional(),
});

/**
 * POST /api/tasks/progress { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone? } → { listType, notesMarkdown, asked }.
 * `asked` is the question Adamya was asked (a step of a job's thread took place), null when nothing was asked.
 * A job's thread can be named by a step's id or by its own ("job-<listingId>"): both lead to the same result.
 */
export async function POST(request: NextRequest) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'Send { taskId, did, next?, waitingOn?, happened?: { taskId?, at? }, partDone? }; did, next and waitingOn are one line each.' }, { status: 400 });
  const { did, next, waitingOn, happened, partDone } = parsed.data;
  // A chat begun in a task that was since merged into another still names the old task: it leads to the merged one.
  // A step of a job's thread leads to the thread: what was done for a round is the job's progress. The thread's
  // own id (its workspace chat posts with it) leads to the thread too.
  const asked = mergedInto(parsed.data.taskId);
  const threadId = adoptedThreadOf(asked);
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
  let asking: ReturnType<typeof proposeHappened> | undefined;
  if (happened && threadId) {
    try {
      asking = proposeHappened({ asked, threadId, happened });
    } catch (error) {
      console.error('Task work: progress could not ask whether the step took place:', error);
      asking = { ok: false, error: 'The Journal could not record the question.' };
    }
  }
  if (asking && !asking.ok) return NextResponse.json({ success: false, error: `The progress was recorded, but not that a step took place, and Adamya was not asked. ${asking.error}` }, { status: 400 });
  return NextResponse.json({ success: true, data: { ...written, asked: asking?.ok ? asking.text : null } });
}
