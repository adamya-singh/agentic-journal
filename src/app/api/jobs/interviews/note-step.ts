import { NextRequest } from 'next/server';
import { z } from 'zod';
import { writtenAfter } from '@/lib/interviews/round-state';
import { readInterviews } from '@/lib/interviews/store';
import { jobThreadId } from '@/lib/interviews/thread';
import type { InterviewProcess, StoredNote } from '@/lib/interviews/types';
import { JOURNAL_LOOPBACK } from '@/lib/same-origin';
import { POST as progressRoute } from '../../tasks/progress/route';
import { bookedTime } from '../../tasks/steps/time';
import { cachedThread } from '../thread/load';
import { askTookPlace, begunMeetings } from '../thread/took-place';

// A casebook note is evidence that a round was held. Saved with the step it finishes, it makes the same move as an
// OpenClaw chat does (POST /api/tasks/progress with stepDone), the note being the proof. Saved without one, while that
// round's meeting step is still open, the answer says so and Adamya is asked, once the meeting's booked time is over.
// The note is saved before any of this, so nothing here can lose it. The routes and scripts/interviews.ts share it; the script calls the Journal for it, because
// the tasks, the applications and OpenClaw's work are locked inside the server and a second process would write past it.

const taskId = z.string().min(1).max(200);
export const NoteStepSchema = z.object({
  /** The step this note finishes: its task id, and when it ended (else the end of its booked time). */
  finishes: z.object({ taskId, at: z.string().datetime({ offset: true }).optional() }).optional(),
  // What follows it, as POST /api/tasks/progress takes it (and checks it): one of these, or none when it is not known.
  nextStep: z.record(z.unknown()).optional(), waitingOn: z.string().max(400).optional(), nothingFollows: z.boolean().optional(),
});
export type NoteStepInput = z.infer<typeof NoteStepSchema>;

export interface NoteStep {
  /** One line for whoever saved the note. */
  said: string;
  /** The step the note finished, or the one still open that he is asked about. */
  taskId?: string;
  finished: boolean;
  asked: boolean;
}

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const quoted = (text: string) => `“${clip(text, 90)}”`;

/** The command that says which step a saved note finishes. */
const finishCommand = (process: InterviewProcess, note: StoredNote, step: string) =>
  `node scripts/interviews.ts note --process ${process.id} --note-id ${note.id} --finishes ${step}`;
const FOLLOWS = '--waiting-on "<who has to act next, for what>", --next-step "<text>" --next-date YYYY-MM-DD (--next-start HH:MM --next-end HH:MM), or --nothing-follows true; none of them when it is not known';

async function finish(process: InterviewProcess, note: StoredNote, input: NoteStepInput): Promise<NoteStep> {
  const { finishes, ...follows } = input;
  const step = finishes!.taskId;
  const steps = process.listingId ? cachedThread(jobThreadId(process.listingId))?.steps ?? [] : null;
  const mine = steps?.find((one) => one.taskId === step);
  if (steps && !mine) {
    const open = steps.filter((one) => one.open).map((one) => `${one.taskId} (${clip(one.text, 60)})`).join('; ') || 'none';
    return { said: `The note is saved, but no step was finished: ${step} is not a step of this job. Its open steps: ${open}.`, finished: false, asked: false };
  }
  const what = `Interviews note “${clip(note.title, 100)}” (${note.kind})`;
  const response = await progressRoute(new NextRequest(`${JOURNAL_LOOPBACK}/api/tasks/progress`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId: step, did: `Saved the ${what}.`, stepDone: { taskId: step, ...(finishes!.at ? { at: finishes!.at } : {}), proof: what }, ...follows }),
  }));
  const answer = await response.json().catch(() => null) as { success?: boolean; done?: boolean; error?: string; data?: { asked?: string | null; advanced?: { doneTaskId: string | null; nextTaskId: string | null; waitingOn?: string } } } | null;
  if (answer?.done) return { said: `The note is saved. ${answer.error}`, taskId: step, finished: true, asked: false };
  if (!response.ok || !answer?.success) {
    return { said: `The note is saved, but its step was not finished. ${answer?.error ?? 'The Journal could not finish it.'}`, taskId: step, finished: false, asked: false };
  }
  // The task is no step of a job's thread, so nothing is finished before his Done.
  if (answer.data?.asked) return { said: `The note is saved. Adamya is asked on Sunrise whether ${mine ? quoted(mine.text) : 'the task'} is done; it stays open until his Done.`, taskId: step, finished: false, asked: true };
  const advanced = answer.data?.advanced;
  const next = advanced?.waitingOn ? `now waiting on ${advanced.waitingOn}`
    : advanced?.nextTaskId ? `next: ${quoted(String(input.nextStep?.text ?? ''))} on ${String(input.nextStep?.dueDate ?? '')}`
      : input.nothingFollows ? 'nothing follows' : 'what follows is not said yet';
  const name = mine ? quoted(mine.text) : 'the task';
  return { said: `The note is saved. ${advanced?.doneTaskId ? `${name} is done` : `${name} stays open`}; ${next}.`, taskId: step, finished: !!advanced?.doneTaskId, asked: false };
}

/** Whether a note tells how a round went. A transcript or a post-mortem does, also when no round was named with it. */
const tells = (note: StoredNote) => note.round !== 'before' || note.kind === 'transcript' || note.kind === 'post-mortem';

/**
 * The round's meeting step that a note left open, and the question about it. Null when there is none: prep, a round
 * whose step is finished or has not begun, or a job that is over.
 */
function leftOpen(process: InterviewProcess, note: StoredNote, now: Date): NoteStep | null {
  if (!process.listingId || !tells(note)) return null;
  const rounds = new Map(cachedThread(jobThreadId(process.listingId))?.steps.map((step) => [step.taskId, step.roundId]));
  const named = !['before', 'after'].includes(note.round);
  const task = begunMeetings(process.listingId, now)
    .filter((one) => (!named || rounds.get(one.id) === note.round) && writtenAfter(note, bookedTime(one)!.start.toISOString()))
    .at(-1);
  if (!task) return null;
  const asked = askTookPlace(process.listingId, task, now);
  const answer = {
    asked: 'Adamya is asked whether it took place',
    'asked before': 'Adamya was already asked whether it took place and is not asked again',
    'not over': 'Its booked time is not over; if it is still open after that, Adamya is asked whether it took place',
    'not asked': 'Adamya is not asked about it',
  }[asked];
  return {
    said: `The note is saved, but its step ${quoted(task.text)} is still open. ${answer}. If the note shows it was held, finish it: ${finishCommand(process, note, task.id)} and add what follows: ${FOLLOWS}.`,
    taskId: task.id, finished: false, asked: asked === 'asked',
  };
}

/** What a saved note does to the job's steps. Never throws: the note is saved whatever happens here. */
export async function noteStep(processId: string, noteId: string, input: NoteStepInput, now = new Date()): Promise<NoteStep | null> {
  try {
    const process = readInterviews().processes.find((one) => one.id === processId);
    const note = process?.notes.find((one) => one.id === noteId);
    if (!process || !note) return { said: 'This Journal does not have that note, so no step was finished.', finished: false, asked: false };
    if (input.finishes) return await finish(process, note, input);
    if (input.nextStep || input.waitingOn || input.nothingFollows) {
      return { said: 'The note is saved, but what follows was not set: name the step the note finishes with it.', finished: false, asked: false };
    }
    return leftOpen(process, note, now);
  } catch (error) {
    console.error('Interviews: the step of a saved note could not be looked at:', error);
    return { said: 'The note is saved, but the Journal could not look at its step.', finished: false, asked: false };
  }
}
