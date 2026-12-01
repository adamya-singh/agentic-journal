import { randomUUID } from 'crypto';
import type { ListType, Task } from '@/lib/types';
import { listingIdOf } from '@/lib/interviews/thread';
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
  input: { asked: string; threadId: string; happened: { taskId?: string; at?: string } },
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
  const text = `${clip(ref.task.text, 90)} took place: ${said(endedAt)}.`;
  const item = proposeStepDone(input.threadId, { taskId: ref.task.id, text, completedAt: endedAt.toISOString() }, now);
  return item ? { ok: true, itemId: item.id, text } : { ok: false, error: 'OpenClaw’s work on this job is off, so nothing was asked.' };
}

/** The list an open step is on, for completing it. */
export function openStep(taskId: string): { task: Task; listType: ListType } | null {
  return openTaskRefs().find((ref) => ref.task.id === taskId) ?? null;
}

/**
 * A finished interview step is the record that the round took place: the job's Overview gets an "interview
 * completed" milestone at that time, tied to the task, so undoing the completion takes it back
 * (withdrawAssessmentCompletion removes any task-made milestone of that task).
 */
export function recordInterviewCompleted(listingId: string, taskId: string, completedAt: string): boolean {
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    const list = data.milestones[listingId] ?? [];
    if (list.some((m) => m.source === 'task' && m.taskId === taskId && !list.some((n) => n.supersedes === m.id))) return false;
    list.push({ id: randomUUID(), kind: 'interview-completed', occurredAt: completedAt, createdAt: new Date().toISOString(), source: 'task', taskId, note: '' });
    data.milestones[listingId] = list;
    saveJson('overview-metadata.json', data);
    return true;
  }) ?? false;
}
