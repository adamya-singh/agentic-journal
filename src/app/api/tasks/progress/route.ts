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
// it ended. On any other task it means his part is finished: with a "Waiting on", the task stops counting as overdue.

const line = z.string().trim().max(PROGRESS_LINE_MAX);
const BodySchema = z.object({
  taskId: z.string().min(1).max(200), did: line.min(1), next: line.optional(), waitingOn: line.optional(),
  happened: z.object({ taskId: z.string().min(1).max(200).optional(), at: z.string().datetime({ offset: true }).optional() }).optional(),
});

/** POST /api/tasks/progress { taskId, did, next?, waitingOn?, happened?: { taskId?, at? } } → { listType, notesMarkdown, asked? } */
export async function POST(request: NextRequest) {
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'Send { taskId, did, next?, waitingOn?, happened?: { taskId?, at? } }; did, next and waitingOn are one line each.' }, { status: 400 });
  const { did, next, waitingOn, happened } = parsed.data;
  // A chat begun in a task that was since merged into another still names the old task: it leads to the merged one.
  // A step of a job's thread leads to the thread: what was done for a round is the job's progress.
  const asked = mergedInto(parsed.data.taskId);
  const threadId = adoptedThreadOf(asked);
  const taskId = threadId ?? asked;
  const written = recordTaskProgress(taskId, { did, next, waitingOn });
  if (!written) return NextResponse.json({ success: false, error: `No open task has the id ${taskId}.` }, { status: 404 });
  let asking: ReturnType<typeof proposeHappened> | undefined;
  try {
    noteChatProgress(taskId, waitingOn, new Date(), !!happened && !threadId);
    if (happened && threadId) asking = proposeHappened({ asked, threadId, happened });
  } catch (error) {
    // The notes are written; a watch that could not be set must not turn that into an error.
    console.error('Task work: progress could not set waiting:', error);
  }
  if (asking && !asking.ok) return NextResponse.json({ success: false, error: `The progress was recorded, but not that a step took place. ${asking.error}` }, { status: 400 });
  return NextResponse.json({ success: true, data: { ...written, ...(asking?.ok ? { asked: asking.text } : {}) } });
}
