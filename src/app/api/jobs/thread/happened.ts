import { randomUUID } from 'crypto';
import type { JobApplicationRecord, ListType, Task } from '@/lib/types';
import { listingIdOf, stepKindOf, storedSteps, type JobNextStep } from '@/lib/interviews/thread';
import { readExtras, saveJson, tryOverviewLockSync } from '../overview/store';
import { openTaskRefs } from '../../tasks/brief/build';
import { proposeStepDone } from '../../tasks/work/actions';
import { readThreads } from './store';

// A step of a job took place. OpenClaw only says so (a chat posts `happened` with its progress); the thread then
// asks Adamya, and his yes marks the step's task done at the time it ended, which is what this works out.

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const said = (at: Date) => at.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/** When a step ended: the time said, else the end of its time range, else its start; never later than now. */
export function stepEndedAt(task: Pick<Task, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'>, at: string | undefined, now: Date): Date {
  const told = Date.parse(at ?? '');
  const time = task.dueTimeEnd ?? task.dueTimeStart;
  const due = task.dueDate && time ? new Date(`${task.dueDate}T${time}:00`).getTime() : NaN;
  const ended = Number.isFinite(told) ? told : Number.isFinite(due) ? due : now.getTime();
  return new Date(Math.min(ended, now.getTime()));
}

/**
 * Asks Adamya whether a step took place. `asked` is the id the chat named (the step's own, or the thread's);
 * `happened.taskId` names the step when the chat is the thread's. An error says what to send instead.
 */
export function proposeHappened(
  input: { asked: string; threadId: string; happened: { taskId?: string; at?: string }; next?: JobNextStep },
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
  const endedAt = stepEndedAt(ref.task, input.happened.at, now);
  // The next step named with it is made by the same yes, so the question says what it will be.
  const next = input.next ? ` Next: ${clip(input.next.text, 90)}, ${dayAndTime(input.next)}.` : '';
  const text = `${clip(ref.task.text, 90)} took place: ${said(endedAt)}.${next}`;
  const item = proposeStepDone(input.threadId, { taskId: ref.task.id, text, completedAt: endedAt.toISOString(), ...(input.next ? { next: input.next } : {}) }, now);
  return item ? { ok: true, itemId: item.id, text } : { ok: false, error: 'OpenClaw’s work on this job is off, so nothing was asked.' };
}

/** The list an open step is on, for completing it. */
export function openStep(taskId: string): { task: Task; listType: ListType } | null {
  return openTaskRefs().find((ref) => ref.task.id === taskId) ?? null;
}

/**
 * Whether a step is the meeting itself, so that finishing it means the round was held. Read from data, never from
 * its words: an interview step with a booked time, or one made as the meeting once its time was booked. A booking
 * step (made from an invite, no time) is not one: finishing it only means the time is booked.
 */
export function isMeetingStep(application: Pick<JobApplicationRecord, 'stepTasks' | 'assessmentTask' | 'interviewTask'> | undefined, task: Pick<Task, 'id' | 'text' | 'dueTimeStart'>): boolean {
  const stored = application ? storedSteps(application).find((step) => step.taskId === task.id) : undefined;
  if ((stored?.kind ?? stepKindOf(task.text)) !== 'interview') return false;
  return !!task.dueTimeStart || stored?.meeting === true;
}

/**
 * A finished interview step is the record that the round took place: the job's Overview gets an "interview
 * completed" milestone at that time, tied to the task, so undoing the completion takes it back
 * (withdrawAssessmentCompletion removes the task-made completion milestones of that task).
 */
export function recordInterviewCompleted(listingId: string, taskId: string, completedAt: string): boolean {
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    const list = data.milestones[listingId] ?? [];
    // The step's own "scheduled" milestone is not a completion: only another "completed" one stops this.
    if (list.some((m) => m.source === 'task' && m.taskId === taskId && m.kind === 'interview-completed' && !list.some((n) => n.supersedes === m.id))) return false;
    list.push({ id: randomUUID(), kind: 'interview-completed', occurredAt: completedAt, createdAt: new Date().toISOString(), source: 'task', taskId, note: '' });
    data.milestones[listingId] = list;
    saveJson('overview-metadata.json', data);
    return true;
  }) ?? false;
}

// ───────────── a booked time ─────────────

const NY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
/** The New York wall clock at an instant, read as if it were UTC. */
function newYorkWall(ms: number): number {
  const part = Object.fromEntries(NY_PARTS.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day), Number(part.hour) % 24, Number(part.minute), Number(part.second));
}

/** The instant a New York day and time ("2026-12-14", "11:00") names, whatever zone the server runs in. */
export function newYorkInstant(day: string, time: string): Date {
  const wall = Date.parse(`${day}T${time}:00Z`);
  let at = wall - (newYorkWall(wall) - wall);
  at = wall - (newYorkWall(at) - at);   // once more, for a day the clocks change
  return new Date(at);
}

/** An instant as a New York day and time: { day: "2026-12-14", time: "11:00" }; null for no time. */
export function newYorkDayTime(iso: string | undefined): { day: string; time: string } | null {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return null;
  const wall = new Date(newYorkWall(ms)).toISOString();
  return { day: wall.slice(0, 10), time: wall.slice(11, 16) };
}

/** "Mon, Dec 14, 11:00 AM–11:30 AM" for a step's day and time; the day alone without a time. */
export function dayAndTime(step: Pick<JobNextStep, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'>): string {
  const clock = (time: string) => newYorkInstant(step.dueDate, time).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  const day = newYorkInstant(step.dueDate, step.dueTimeStart ?? '12:00').toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  return step.dueTimeStart ? `${day}, ${clock(step.dueTimeStart)}${step.dueTimeEnd ? `–${clock(step.dueTimeEnd)}` : ''}` : day;
}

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
