import * as fs from 'fs';
import * as path from 'path';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import type { JobApplicationRecord } from '@/lib/types';
import type { JobNextStep, ThreadAdvance } from '@/lib/interviews/thread';
import type { DoneReceipt } from '../../tasks/done-at/apply';
import type { StepMove, StepNext } from '../../tasks/steps/finish';

// What a job's thread keeps beside the casebook (lib/interviews/thread.ts), by listing id. Small and read and
// written in one go, so the routes that take OpenClaw's progress can use it without waiting on a lock.
const COMMENT = 'Job threads, by listing id: when a job took over its steps’ workspace (adoptedAt), the step task ids it had then and since (steps), what OpenClaw recorded for it (progress, a "## Progress" section), and its last move from one step to the next (lastAdvance, with what undoes it).';

/** What follows a job's step when it is no dated step: a wait on someone, or nothing. */
export type ThreadFollows = Exclude<StepNext, { kind: 'step' }>;

/** A job's last move from one step to the next (thread/advance.ts), with what undoing it needs. */
export interface ThreadAdvanceRecord extends Omit<ThreadAdvance, 'undoable' | 'nextDueTime' | 'waitingOn'> {
  next?: JobNextStep;
  follows?: ThreadFollows;
  nextMade?: boolean;
  made?: string;
  stood?: StepMove['stood'];
  /** Reopens the finished step. Absent when it was already done before the move (by hand). */
  receipt?: DoneReceipt;
  /** What the application pointed at before, put back on undo. */
  before: { interviewTask?: JobApplicationRecord['interviewTask'] };
  /** The "interview scheduled" milestone the move recorded on the Jobs overview. */
  scheduledMilestoneId?: string;
}

export interface ThreadRecord {
  /** Set when the job's steps began opening as one workspace; their chats and OpenClaw's work moved to the job then. */
  adoptedAt?: string;
  /** The ids of its step tasks, open and done, so a step leads to its thread without reading every application. */
  steps?: string[];
  /** A "## Progress" section, as a task's notes hold one. */
  progress?: string;
  lastAdvance?: ThreadAdvanceRecord;
}
interface ThreadsFile { _comment?: string; version: 1; threads: Record<string, ThreadRecord> }

export const threadsFilePath = () => path.join(jobsDataDir(), 'threads.json');

export function readThreads(): Record<string, ThreadRecord> {
  try {
    const file = JSON.parse(fs.readFileSync(threadsFilePath(), 'utf-8')) as Partial<ThreadsFile>;
    return file.threads && typeof file.threads === 'object' ? file.threads : {};
  } catch {
    return {};
  }
}

export function mutateThreads<T>(run: (threads: Record<string, ThreadRecord>) => T): T {
  const threads = readThreads();
  const result = run(threads);
  writeJsonFileAtomic(threadsFilePath(), { _comment: COMMENT, version: 1, threads } satisfies ThreadsFile);
  return result;
}

/** Every task id that is a step of an adopted thread. */
export function adoptedStepIds(threads = readThreads()): Set<string> {
  return new Set(Object.values(threads).flatMap((record) => (record.adoptedAt ? record.steps ?? [] : [])));
}

/** The adopted thread a task is a step of, as its listing id; null for every other task. */
export function adoptedListingOf(taskId: string, threads = readThreads()): string | null {
  for (const [listingId, record] of Object.entries(threads)) {
    if (record.adoptedAt && record.steps?.includes(taskId)) return listingId;
  }
  return null;
}
