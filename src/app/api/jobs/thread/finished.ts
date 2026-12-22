import * as fs from 'fs';
import * as path from 'path';
import { jobsDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import { jobThreadId, listingIdOf, stepKindOf, storedSteps } from '@/lib/interviews/thread';
import { leaseLive, pendingItems, type TaskWork } from '@/lib/task-work';
import { openTaskRefs } from '../../tasks/brief/build';
import { newYorkDayTime, dayAndTime } from '../../tasks/steps/time';
import { readCompletedTaskIndex } from '../../tasks/today/today-store-utils';
import { queueWhatFollows } from '../../tasks/work/actions';
import { readTaskWorkFile } from '../../tasks/work/store';
import { readJobApplicationsStore } from '../application-store-utils';
import { liveJobRefs } from './brief';
import { isMeetingStep, jobsOfSteps, recordInterviewCompleted } from './held';
import { adoptedListingOf, readThreads } from './store';

// Every finished step of a job is looked at once, by the five-minute pass, however it was finished: OpenClaw's Python
// CLI completes tasks by writing the files itself, so nothing on the server sees it happen. Its records are made (they
// are safe to write twice), and when nobody said what follows it, OpenClaw's task worker is given the job once to find
// out. Tasks that were finished before the first pass are written down then, and are never touched.

const COMMENT = 'Finished steps of jobs the five-minute pass has looked at. "before": every task that was already finished at its first run (since), left alone for good. "steps": each step finished after that, by task id, and whether what follows it is open (looked at again), known, or was asked of OpenClaw’s task worker, which happens once.';

interface FinishedStep {
  listingId: string;
  /** When the pass first saw it finished. */
  seenAt: string;
  /** 'known' also stands for a step nothing is asked about. */
  follows: 'open' | 'known' | 'asked';
  /** It was open again after that: finished once more, its records are made again, but nothing is asked twice. */
  reopened?: true;
}
interface FinishedFile { _comment?: string; version: 1; since: string; before: string[]; steps: Record<string, FinishedStep> }

const finishedFilePath = () => path.join(jobsDataDir(), 'finished-steps.json');

/** Null when the pass never ran. A file that cannot be read throws: read as a first run, it would forget what was asked. */
function readFinished(): FinishedFile | null {
  if (!fs.existsSync(finishedFilePath())) return null;
  const file = JSON.parse(fs.readFileSync(finishedFilePath(), 'utf-8')) as FinishedFile;
  if (!Array.isArray(file.before) || !file.steps) throw new Error('finished-steps.json is not what the pass writes');
  return file;
}
/** When the pass first ran; null before that. What was over by then is left alone. */
export const finishedSince = (): string | null => readFinished()?.since ?? null;
const write = (file: Omit<FinishedFile, '_comment'>) => writeJsonFileAtomic(finishedFilePath(), { _comment: COMMENT, ...file } satisfies FinishedFile);

/**
 * Whether what follows a finished step of a job is known: it was named when the step was finished or in a move since,
 * another step of the job is open (an invite may have made one), or the job waits on someone. A later move of the job
 * covers it as well (the step it led to may be finished by the time the pass looks), but not the one that led to it.
 */
function isKnown(step: FinishedStep, taskId: string, completedAt: string, open: ReadonlySet<string>, record: TaskWork | undefined): boolean {
  const thread = readThreads()[step.listingId];
  const last = thread?.lastAdvance;
  const named = !!last && !!(last.next || last.follows) && (last.doneTaskId === taskId || (last.nextTaskId !== taskId && last.at >= completedAt));
  return named || !!record?.waiting || (thread?.steps ?? []).some((id) => open.has(id));
}

/** The pass over finished steps. Returns the steps whose job was given to the task worker. */
export function settleFinishedSteps(now = new Date()): string[] {
  const done = readCompletedTaskIndex().tasks;
  const file = readFinished();
  if (!file) {
    write({ version: 1, since: now.toISOString(), before: Object.keys(done), steps: {} });
    return [];
  }
  const was = JSON.stringify(file);
  const open = new Set(openTaskRefs().map((ref) => ref.task.id));
  // Only a task seen open is reopened: one missing from the finished ones may be a file that did not read.
  file.before = file.before.filter((id) => !open.has(id));
  for (const [id, step] of Object.entries(file.steps)) {
    if (!open.has(id)) continue;
    if (step.follows === 'asked') step.reopened = true; else delete file.steps[id];
  }

  // Reading the jobs brings the steps their threads keep up to date: a chat's task joins by the link in its notes.
  const live = new Set(liveJobRefs().map((ref) => ref.task.id));
  const { applications } = readJobApplicationsStore();
  const before = new Set(file.before);
  const records = readTaskWorkFile().records;
  const ask: { taskId: string; threadId: string }[] = [];
  for (const [taskId, listingIds] of jobsOfSteps(applications)) {
    const task = done[taskId];
    if (!task || open.has(taskId) || before.has(taskId)) continue;
    let step = file.steps[taskId];
    if (!step || step.reopened) {
      for (const id of listingIds) if (isMeetingStep(applications[id], task)) recordInterviewCompleted(id, taskId, task.completedAt);
      const listingId = adoptedListingOf(taskId) ?? listingIds[0];
      step = file.steps[taskId] = { listingId, seenAt: now.toISOString(), follows: step ? 'asked' : 'open' };
    }
    if (step.follows !== 'open') continue;
    const threadId = jobThreadId(step.listingId);
    const record = records[threadId];
    // After an assessment the employer writes next, and the job email run already watches for that.
    const application = applications[step.listingId];
    const kind = (application && storedSteps(application).find((one) => one.taskId === taskId)?.kind) ?? stepKindOf(task.text);
    // A job with an outcome, one with no thread, and one he took back from OpenClaw are not looked into.
    if (kind === 'assessment' || !live.has(threadId) || record?.status === 'off' || isKnown(step, taskId, task.completedAt, open, record)) step.follows = 'known';
    // A question he has not answered or a run that is still going may say it.
    else if (pendingItems(record).length === 0 && !leaseLive(record, now)) {
      step.follows = 'asked';
      ask.push({ taskId, threadId });
    }
  }
  // Written down before the job is handed over: a pass that dies in between never asks twice.
  if (JSON.stringify(file) !== was) write(file);
  for (const { taskId, threadId } of ask) queueWhatFollows(threadId, `“${done[taskId].text}” is done and what follows is not known`, now);
  return ask.map((one) => one.taskId);
}

/**
 * What a run on a job is told when a finished step of it still has nothing after it: which step, and how to say what
 * follows. It comes with the claim's rules, for as long as nobody has said it. Null for any other run.
 */
export function whatFollowsRule(threadId: string, record: TaskWork, journalUrl: string): string | null {
  const listingId = listingIdOf(threadId);
  if (!listingId) return null;
  const steps = Object.entries(readFinished()?.steps ?? {}).filter(([, step]) => step.listingId === listingId && step.follows === 'asked');
  const open = steps.length ? new Set(openTaskRefs().map((ref) => ref.task.id)) : new Set<string>();
  const done = readCompletedTaskIndex().tasks;
  const [last] = steps.filter(([id, step]) => done[id] && !open.has(id) && !isKnown(step, id, done[id].completedAt, open, record))
    .sort(([a], [b]) => done[b].completedAt.localeCompare(done[a].completedAt));
  if (!last) return null;
  const [taskId] = last;
  const { text, completedAt } = done[taskId];
  const at = newYorkDayTime(completedAt);
  return `What follows a finished step: “${text}” (task id ${taskId}) of this job is done${at ? ` (${dayAndTime({ dueDate: at.day, dueTimeStart: at.time })}, New York)` : ''}, and nobody has said what comes next. Finding that out is this run's one step, and setting it is allowed here although the task itself stays as it is. `
    + 'Read the job\'s brief, its Interviews casebook files (the brief names their paths) and the employer\'s emails since that step. When they show what comes next, send it once: '
    + `POST ${journalUrl}/api/tasks/progress with JSON { "taskId": "${taskId}", "did": "<one line: what you found and where>", "stepDone": { "taskId": "${taskId}", "proof": "<what shows it: the email's subject, the note>" } } and exactly one of these beside it: `
    + '"nextStep": { "text": "<the next step, in a few words>", "dueDate": "YYYY-MM-DD", "dueTimeStart": "HH:MM", "dueTimeEnd": "HH:MM" } when it has a date (New York time; the times are optional); '
    + '"waitingOn": "<who has to act next, and for what>" when someone outside has to act first; "nothingFollows": true when the process is over. '
    + 'The Journal then makes the step or keeps the wait. After "waitingOn" close with `waiting` on the same words; otherwise close with `rest`. '
    + 'When nothing you read shows it, set nothing and never guess a date or a person: close with `ask` and one question for Adamya, or with `rest`.';
}
