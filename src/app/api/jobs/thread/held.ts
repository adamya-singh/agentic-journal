import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { jobsDataDir } from '@/lib/backend-data';
import { stepKindOf, storedSteps } from '@/lib/interviews/thread';
import type { JobApplicationRecord, Task } from '@/lib/types';
import { readJobApplicationsStore } from '../application-store-utils';
import { readExtras, saveJson, tryOverviewLockSync } from '../overview/store';
import { readCompletedTaskIndex } from '../../tasks/today/today-store-utils';
import { readThreads, threadsFilePath } from './store';

// A round was held: the record a finished meeting step leaves on the Jobs overview, whatever finished it. Completing
// a task runs this (today/completion-utils.ts), also inside a move that already holds the applications: so nothing
// here takes their lock, finishes a step, or writes anything that would be wrong to write twice.

type StepApplication = Pick<JobApplicationRecord, 'stepTasks' | 'assessmentTask' | 'interviewTask'>;

/**
 * Whether a step is the meeting itself, so that finishing it means the round was held. Read from data, never from
 * its words: an interview step with a booked time, or one made as the meeting once its time was booked. A booking
 * step (made from an invite, no time) is not one: finishing it only means the time is booked.
 */
export function isMeetingStep(application: StepApplication | undefined, task: Pick<Task, 'id' | 'text' | 'dueTimeStart'>): boolean {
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
