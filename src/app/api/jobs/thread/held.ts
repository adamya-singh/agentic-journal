import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { jobsDataDir } from '@/lib/backend-data';
import { isMeeting, saysMeeting, storedSteps } from '@/lib/interviews/thread';
import type { JobApplicationRecord, Task } from '@/lib/types';
import { readJobApplicationsStore } from '../application-store-utils';
import { readExtras, saveJson, tryOverviewLockSync } from '../overview/store';
import { readCompletedTaskIndex } from '../../tasks/today/today-store-utils';
import { readThreads, threadsFilePath } from './store';

// A round was held: the record a finished meeting step leaves on the Jobs overview, whatever finished it. Completing
// a task runs this (today/completion-utils.ts), also inside a move that already holds the applications: so nothing
// here takes their lock, finishes a step, or writes anything that would be wrong to write twice.

type StepApplication = Pick<JobApplicationRecord, 'stepTasks' | 'assessmentTask' | 'interviewTask'>;

type StepTask = Pick<Task, 'id' | 'text' | 'dueTimeStart' | 'dueTimeEnd'>;
const storedStep = (application: StepApplication | undefined, taskId: string) => application && storedSteps(application).find((step) => step.taskId === taskId);

/** Whether a step of a job is the meeting itself (isMeeting), as the application stores it or else from its words and times. */
export const isMeetingStep = (application: StepApplication | undefined, task: StepTask): boolean => isMeeting(storedStep(application, task.id), task);

/**
 * Whether a step's time is when it takes place, not a deadline: it is not over before then, and it ended when it was
 * booked to when nobody says otherwise. A meeting a chat wrote down with only its start is one here too.
 */
export function stepTakesPlace(application: StepApplication | undefined, task: StepTask): boolean {
  if (isMeetingStep(application, task)) return true;
  const stored = storedStep(application, task.id);
  return stored?.kind !== 'assessment' && (!!task.dueTimeEnd || (!stored && !!task.dueTimeStart && saysMeeting(task.text)));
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

/** The jobs each step task belongs to, by task id: the ties stored on an application, and the steps its thread keeps. */
export function jobsOfSteps(applications: Record<string, JobApplicationRecord>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (taskId: string, listingId: string) => {
    const jobs = out.get(taskId);
    if (!jobs) out.set(taskId, [listingId]);
    else if (!jobs.includes(listingId)) jobs.push(listingId);
  };
  for (const [listingId, application] of Object.entries(applications)) for (const step of storedSteps(application)) add(step.taskId, listingId);
  for (const [listingId, thread] of Object.entries(readThreads())) for (const taskId of thread.steps ?? []) add(taskId, listingId);
  return out;
}

/** Most finished tasks are no job's step; a text search spares parsing the whole applications store. */
export function namedInJobs(taskId: string): boolean {
  return [path.join(jobsDataDir(), 'applications.json'), threadsFilePath()].some((file) => fs.existsSync(file) && fs.readFileSync(file, 'utf-8').includes(taskId));
}

/** A finished meeting step is recorded on each job it is a step of; every other task records nothing. */
export function recordInterviewCompletions(taskId: string): void {
  if (!namedInJobs(taskId)) return;
  const done = readCompletedTaskIndex().tasks[taskId];
  if (!done) return;
  const { applications } = readJobApplicationsStore();
  for (const listingId of jobsOfSteps(applications).get(taskId) ?? []) {
    if (isMeetingStep(applications[listingId], done)) recordInterviewCompleted(listingId, taskId, done.completedAt);
  }
}
