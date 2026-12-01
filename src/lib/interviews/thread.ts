// A job's thread: the one workspace an interview process keeps from its first invite to its outcome. The
// journal tasks made for it (an assessment, each round) are its steps: each has its own date and is done when
// that step is over. What the job waits on between steps is a state of the thread, not a task.
// The thread goes by the id "job-<listingId>" in the workspace's stores (its work, its chats, OpenClaw's work
// on it), the way an experiment goes by "exp-<id>" (lib/experiments/brief.ts).
// Pure: the stores are read by app/api/jobs/thread/load.ts.
import type { JobApplicationRecord, JobEmployerStage, JobStepTask, ListType } from '@/lib/types';
import { linkedJobs, type TaskLike } from './tasks';
import type { NoteKind, ProcessView, RoundKind, RoundState } from './types';

const PREFIX = 'job-';
/** The id a job's thread goes by in the workspace's stores. */
export const jobThreadId = (listingId: string) => `${PREFIX}${listingId}`;
/** The listing a workspace id names, or null when the id is a task's (or an experiment's). */
export const listingIdOf = (id: string): string | null => (id.startsWith(PREFIX) && id.length > PREFIX.length ? id.slice(PREFIX.length) : null);

/** A job has a thread once the employer is interviewing: before that there is nothing to carry between steps. */
const THREAD_STAGES: ReadonlySet<JobEmployerStage> = new Set(['interview', 'offer']);
export const atThreadStage = (application: Pick<JobApplicationRecord, 'employerStage'> | undefined): boolean =>
  !!application?.employerStage && THREAD_STAGES.has(application.employerStage);

/** The steps stored on an application: every task made for it, the current assessment and interview tasks included. */
export function storedSteps(application: Pick<JobApplicationRecord, 'stepTasks' | 'assessmentTask' | 'interviewTask'>): JobStepTask[] {
  const steps = [...(application.stepTasks ?? [])];
  const has = (taskId: string) => steps.some((step) => step.taskId === taskId);
  const { assessmentTask, interviewTask } = application;
  if (assessmentTask && !has(assessmentTask.taskId)) steps.push({ taskId: assessmentTask.taskId, kind: 'assessment', createdAt: assessmentTask.createdAt });
  if (interviewTask && !has(interviewTask.taskId)) {
    steps.push({ taskId: interviewTask.taskId, kind: 'interview', createdAt: interviewTask.createdAt, ...(interviewTask.gmailMessageId ? { gmailMessageId: interviewTask.gmailMessageId } : {}) });
  }
  return steps;
}

/**
 * Which job each task is a step of, by task id. A tie stored on the application wins; then a link to the
 * application (or to its Interviews page) in the task's notes. A task that only names the company is never a
 * step. A task tied to several applications (one assessment for several postings) is the first one's.
 */
export function stepIndex(
  applications: Record<string, Pick<JobApplicationRecord, 'listingId' | 'stepTasks' | 'assessmentTask' | 'interviewTask'>>,
  tasks: Iterable<Pick<TaskLike, 'id' | 'notesMarkdown'>>,
  /** Interviews page id → listing id, for notes that link the casebook rather than the application. */
  processes: Record<string, string> = {},
): Map<string, string> {
  const index = new Map<string, string>();
  for (const application of Object.values(applications)) {
    for (const step of storedSteps(application)) if (!index.has(step.taskId)) index.set(step.taskId, application.listingId);
  }
  for (const task of tasks) {
    if (index.has(task.id)) continue;
    for (const link of linkedJobs(task.notesMarkdown)) {
      const listingId = processes[link] ?? link.replace(/^listing:/, '');
      if (applications[listingId]) { index.set(task.id, listingId); break; }
    }
  }
  return index;
}

/** What kind of step a task with no stored tie is, from its words. */
export function stepKindOf(text: string): JobStepTask['kind'] {
  if (/\b(oa|assessment|take-?home|hackerrank|codesignal)\b/i.test(text)) return 'assessment';
  if (/\b(interview|intro chat|chat|call|screen|round|onsite|on-site|meet)\b/i.test(text)) return 'interview';
  return 'other';
}

export interface ThreadProgress { next?: string; waitingOn?: string; log: string[] }

/** The thread's "## Progress" section (lib/task-progress.ts writes it) as its parts; the log is oldest first. */
export function parseProgress(markdown: string | undefined): ThreadProgress {
  const out: ThreadProgress = { log: [] };
  let inside = false;
  for (const raw of (markdown ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (/^#{1,2}\s/.test(line)) { inside = line.toLowerCase() === '## progress'; continue; }
    if (!inside || line === '') continue;
    const next = /^- \*\*Next:\*\*\s*(.*)$/i.exec(line);
    const waiting = /^- \*\*Waiting on:\*\*\s*(.*)$/i.exec(line);
    if (next) { if (next[1]) out.next = next[1]; else delete out.next; }
    else if (waiting) { if (waiting[1]) out.waitingOn = waiting[1]; else delete out.waitingOn; }
    else out.log.push(line.replace(/^-\s*/, ''));
  }
  return out;
}

export interface ThreadStep {
  taskId: string;
  text: string;
  kind: JobStepTask['kind'];
  /** Still on a list. A step that is neither open nor done was let go or merged away, and is left out. */
  open: boolean;
  /** The list an open step is on, for its own Done and Let go. */
  listType?: ListType;
  dueDate?: string;
  /** "08:30" or "08:30–08:50". */
  dueTime?: string;
  completedAt?: string;
  /** The casebook round this step was made for, when it can be told. */
  roundId?: string;
}

export interface ThreadRound {
  id: string;
  name: string;
  kind: RoundKind;
  state: RoundState;
  at?: string;
  time?: string;
  /** The step task made for this round: the open one, or the latest done one. */
  stepTaskId?: string;
}

/** What OpenClaw's work record says the job waits on (lib/task-work.ts), when it waits. */
export interface ThreadWaiting { on: string; since: string; checkAfter: string }

export interface JobThreadView {
  /** "job-<listingId>". */
  id: string;
  listingId: string;
  /** The Interviews page of this job. */
  processKey: string;
  casebookHref: string;
  company: string;
  role: string;
  domain?: string;
  postingUrl?: string;
  appliedAt?: string;
  stage?: JobEmployerStage;
  /** "Interviewing", "Offer", "Rejected"…, as the casebook says it. */
  stageLabel: string;
  /** Still going: no outcome yet. */
  open: boolean;
  /** Only an adopted thread changes how its steps open and where their chats and progress are kept. */
  adoptedAt?: string;
  rounds: ThreadRound[];
  steps: ThreadStep[];
  progress: ThreadProgress;
  waiting?: ThreadWaiting;
  notes: { id: string; title: string; kind: NoteKind; round: string; date: string }[];
}

const NEW_YORK_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const localDay = (iso: string | undefined): string | undefined => {
  const at = Date.parse(iso ?? '');
  return Number.isFinite(at) ? NEW_YORK_DAY.format(new Date(at)) : undefined;
};

/** The round a step was made for: the one its invite email was folded into, else the one booked for its due day. */
function roundOfStep(
  step: { kind: JobStepTask['kind']; gmailMessageId?: string; dueDate?: string },
  application: Pick<JobApplicationRecord, 'employerUpdates'>,
  rounds: ProcessView['rounds'],
): string | undefined {
  if (step.gmailMessageId) {
    const update = (application.employerUpdates ?? []).find((u) => u.gmailMessageId === step.gmailMessageId || u.emailMessageIds?.includes(step.gmailMessageId!));
    const round = update && rounds.find((r) => r.updateIds?.includes(update.id));
    if (round) return round.id;
  }
  if (step.dueDate) {
    const round = rounds.find((r) => r.kind !== 'oa' && localDay(r.at) === step.dueDate);
    if (round) return round.id;
  }
  if (step.kind === 'assessment') return rounds.findLast((r) => r.kind === 'oa')?.id;
  return undefined;
}

/**
 * The thread as the workspace shows it, from the job's casebook page (which already has its rounds, its notes
 * and the tasks tied to it) and what is kept beside it.
 */
export function buildThread(input: {
  process: ProcessView;
  application: Pick<JobApplicationRecord, 'listingId' | 'employerStage' | 'employerUpdates' | 'stepTasks' | 'assessmentTask' | 'interviewTask'>;
  stored?: { adoptedAt?: string; progress?: string };
  /** The list each open task is on. */
  listTypes?: Record<string, ListType>;
  waiting?: ThreadWaiting;
}): JobThreadView {
  const { process, application, stored } = input;
  const ties = new Map(storedSteps(application).map((step) => [step.taskId, step]));
  const steps: ThreadStep[] = process.tasks.filter((task) => task.via !== 'name').map((task) => {
    const tie = ties.get(task.id);
    const kind: JobStepTask['kind'] = tie?.kind ?? (task.via === 'assessment' || task.via === 'interview' ? task.via : stepKindOf(task.text));
    const roundId = roundOfStep({ kind, gmailMessageId: tie?.gmailMessageId, dueDate: task.dueDate }, application, process.rounds);
    return {
      taskId: task.id, text: task.text, kind, open: !task.done,
      ...(!task.done && input.listTypes?.[task.id] ? { listType: input.listTypes[task.id] } : {}),
      ...(task.dueDate ? { dueDate: task.dueDate } : {}),
      ...(task.dueTime ? { dueTime: task.dueTime } : {}),
      ...(task.completedAt ? { completedAt: task.completedAt } : {}),
      ...(roundId ? { roundId } : {}),
    };
  });
  // Oldest first, the way the rounds run: done steps by when they were done, then open ones by when they are due.
  const order = (step: ThreadStep) => (step.open ? `1${step.dueDate ?? '9999'}${step.dueTime ?? ''}` : `0${step.completedAt ?? ''}`);
  steps.sort((a, b) => order(a).localeCompare(order(b)));
  const stepOfRound = (roundId: string) => {
    const mine = steps.filter((step) => step.roundId === roundId);
    return (mine.find((step) => step.open) ?? mine.at(-1))?.taskId;
  };
  return {
    id: jobThreadId(application.listingId),
    listingId: application.listingId,
    processKey: process.key,
    casebookHref: `/jobs/interviews?process=${encodeURIComponent(process.key)}`,
    company: process.company,
    role: process.role,
    ...(process.domain ? { domain: process.domain } : {}),
    ...(process.postingUrl ? { postingUrl: process.postingUrl } : {}),
    ...(process.appliedAt ? { appliedAt: process.appliedAt } : {}),
    ...(application.employerStage ? { stage: application.employerStage } : {}),
    stageLabel: process.outcome.label,
    open: process.outcome.kind === 'open',
    ...(stored?.adoptedAt ? { adoptedAt: stored.adoptedAt } : {}),
    rounds: process.rounds.filter((round) => round.state !== 'cancelled').map((round) => {
      const stepTaskId = stepOfRound(round.id);
      return {
        id: round.id, name: round.name, kind: round.kind, state: round.state,
        ...(round.at ? { at: round.at } : {}),
        ...(round.time ? { time: round.time } : {}),
        ...(stepTaskId ? { stepTaskId } : {}),
      };
    }),
    steps,
    progress: parseProgress(stored?.progress),
    ...(input.waiting ? { waiting: input.waiting } : {}),
    notes: process.notes.filter((note) => !note.draft).map((note) => ({ id: note.id, title: note.title, kind: note.kind, round: note.round, date: note.date })),
  };
}
