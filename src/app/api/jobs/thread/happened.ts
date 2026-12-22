import { randomUUID } from 'crypto';
import { listingIdOf, type JobNextStep } from '@/lib/interviews/thread';
import { readExtras, saveJson, tryOverviewLockSync } from '../overview/store';
import { openTaskRefs } from '../../tasks/brief/build';
import { proposeStepDone } from '../../tasks/work/actions';
import { bookedTime, dayAndTime, stepEndedAt, whenProblem } from '../../tasks/steps/time';
import { readJobApplicationsStore } from '../application-store-utils';
import { stepTakesPlace } from './held';
import { readThreads } from './store';

// A step's times and its open task are the same for every kind of step (tasks/steps); the job code takes them from here.
export { dayAndTime, newYorkDayTime, newYorkInstant, stepEndedAt } from '../../tasks/steps/time';
export { openStep } from '../../tasks/steps/finish';
export { isMeetingStep, recordInterviewCompleted } from './held';

// A step of a job took place. OpenClaw only says so (a chat posts `happened` with its progress); the thread then
// asks Adamya, and his yes marks the step's task done at the time it ended, which is what this works out.

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const said = (at: Date) => at.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/**
 * Asks Adamya whether a step took place. `asked` is the id the chat named (the step's own, or the thread's);
 * `happened.taskId` names the step when the chat is the thread's. An error says what to send instead.
 */
export function proposeHappened(
  input: { asked: string; threadId: string; happened: { taskId?: string; at?: string }; next?: JobNextStep; waitingOn?: string },
  now = new Date(),
): { ok: true; itemId: string; text: string } | { ok: false; error: string } {
  const listingId = listingIdOf(input.threadId);
  const steps = new Set((listingId && readThreads()[listingId]?.steps) || []);
  const open = openTaskRefs().filter((ref) => steps.has(ref.task.id));
  const wanted = input.happened.taskId ?? (input.asked !== input.threadId ? input.asked : open.length === 1 ? open[0].task.id : undefined);
  const ref = open.find((one) => one.task.id === wanted);
  if (!ref) {
    const list = open.map((one) => `${one.task.id} (${clip(one.task.text, 60)})`).join('; ') || 'none';
    return { ok: false, error: `Say which open step took place: "happened": { "taskId": "<step task id>", "at": "<ISO time it ended>" }. Open steps of this job: ${list}.` };
  }
  const wrong = input.next && whenProblem(input.next);
  if (wrong) return { ok: false, error: `"nextStep" is not right: ${wrong}` };
  // As the move his yes makes records it: a deadline is not when a thing was done.
  const takesPlace = stepTakesPlace(readJobApplicationsStore().applications[listingId!], ref.task);
  const endedAt = stepEndedAt(takesPlace ? ref.task : {}, input.happened.at, now);
  // The next step named with it is made by the same yes, so the question says what it will be.
  const next = input.next ? ` Next: ${clip(input.next.text, 90)}, ${dayAndTime(input.next)}.` : '';
  const text = `${clip(ref.task.text, 90)} took place: ${said(endedAt)}.${next}`;
  const item = proposeStepDone(input.threadId, { taskId: ref.task.id, text, completedAt: endedAt.toISOString(), booked: bookedTime(ref.task)?.end.toISOString(), ...(input.next ? { next: input.next } : input.waitingOn ? { waitingOn: input.waitingOn } : {}) }, now);
  return item ? { ok: true, itemId: item.id, text } : { ok: false, error: 'OpenClaw’s work on this job is off, so nothing was asked.' };
}

// ───────────── a booked time ─────────────

/**
 * A meeting step has its time: the job's Overview gets an "interview scheduled" milestone at it, tied to the step's
 * task, which places the time on its round in the casebook. A new time for the same task supersedes the one before
 * (the way a correction by hand does). Returns the active milestone's id; undefined when the lock was busy.
 */
export function recordInterviewScheduled(listingId: string, taskId: string, at: Date, now = new Date(), note = ''): string | undefined {
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    const list = data.milestones[listingId] ?? [];
    const before = list.find((m) => m.source === 'task' && m.taskId === taskId && m.kind === 'interview-scheduled' && !list.some((n) => n.supersedes === m.id));
    if (before && Date.parse(before.occurredAt) === at.getTime()) return before.id;
    const id = randomUUID();
    list.push({ id, kind: 'interview-scheduled', occurredAt: at.toISOString(), createdAt: now.toISOString(), source: 'task', taskId, note, ...(before ? { supersedes: before.id } : {}) });
    data.milestones[listingId] = list;
    saveJson('overview-metadata.json', data);
    return id;
  });
}

/** The "scheduled" milestones a step's task recorded, the superseded ones too: its move was taken back. */
export function withdrawInterviewScheduled(listingId: string, taskId: string): number {
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    const list = data.milestones[listingId] ?? [];
    const kept = list.filter((m) => !(m.source === 'task' && m.taskId === taskId && m.kind === 'interview-scheduled'));
    if (kept.length === list.length) return 0;
    data.milestones[listingId] = kept;
    saveJson('overview-metadata.json', data);
    return list.length - kept.length;
  }) ?? 0;
}
