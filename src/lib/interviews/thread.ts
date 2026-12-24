// A job's thread: the one workspace an interview process keeps from its first invite to its outcome. The
// journal tasks made for it (an assessment, each round) are its steps: each has its own date and is done when
// that step is over. What the job waits on between steps is a state of the thread, not a task.
// The thread goes by the id "job-<listingId>" in the workspace's stores (its work, its chats, OpenClaw's work
// on it), the way an experiment goes by "exp-<id>" (lib/experiments/brief.ts).
// Pure: the stores are read by app/api/jobs/thread/load.ts.
import type { JobApplicationRecord, JobEmployerStage, JobStepTask, ListType } from '@/lib/types';
import { linkedJobs, type TaskLike } from './tasks';
import type { NoteKind, ProcessView, RoundKind, RoundState } from './types';
import { parseProgress, type ProgressView as ThreadProgress } from '@/lib/task-progress';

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

/** What a task is told to be a meeting by. */
const MEETING = String.raw`(?:interviews?|intro chat|chat|call|screen|screening|pre-?screen|round|onsite|on-site|meet|meeting)`;
/** Something to do about an interview, before it or after it: preparing, a thank-you note, an email. */
const AROUND = /\b(prep|prepar\w+|rehears\w+|mock|thank|thanks|debrief)\b/i;
const ERRAND = new RegExp(String.raw`^\W*(?:send|e-?mail|write|draft|reply|respond|answer|ask|tell|follow[- ]?up(?!\s+${MEETING}\b)|submit|fill|update|upload|save|review|study|research(?!\s+(?:scientist|engineer|intern|fellow))|read|practi[cs]e|look up|find)\b`, 'i');
/** Getting the meeting its time, not holding it. */
const BOOKING = /^\W*(?:(?:re-?)?(?:schedule|scheduling|book|arrange|confirm|pick|choose|set up|move|propose)|booking (?:a|an|the|my|time|slot))\b/i;
/** Phoning someone ("Call the leasing office"), where "Call with Priya" is the meeting. */
const PHONING = /^\W*call\s+(?!with\b|w\/|at\b|from\b|[^\p{L}])/iu;
/** Other things done about a meeting, or with what came of it. Words that are also companies ("Block phone screen") need a small word after them. */
const HANDLING = /^\W*(?:(?:notes?|summari[sz]e|transcribe|cancel|decline|accept|request|remind|decide|put|add|give|buy|leave|drive|travel|commute|wait)|(?:block|check|log|make|plan|record|test)\s+(?:the|my|an?|for|if|whether|that|on|in|off|out|how|time|\d+))\b/i;
/** "Interview questions", "call notes": the meeting only says which ones. */
const ABOUT = new RegExp(String.raw`\b${MEETING}[\s-]+(?:notes?|questions?|practi[cs]e|follow[- ]?up|feedback|recap|summary|transcript|recording|availability|scheduling|slots?|invite|checklist|outfit)\b`, 'i');
const words = (text: string) => text.replace(/^\s*\[[^\]]*\]\s*/, '');
const aroundMeeting = (text: string) => AROUND.test(text) || ERRAND.test(words(text));

/** What kind of step a task with no stored tie is, from its words. */
export function stepKindOf(text: string): JobStepTask['kind'] {
  if (/\b(oa|assessment|take-?home|hackerrank|codesignal)\b/i.test(text)) return 'assessment';
  if (aroundMeeting(text)) return 'other';
  if (new RegExp(String.raw`\b${MEETING}\b`, 'i').test(text)) return 'interview';
  return 'other';
}

/**
 * Whether a task's words say the meeting itself ("Attend the Lakeview Systems pre-screen", "Call with Priya Raman"), not
 * booking it, preparing for it or something done after it. What stands in brackets is left out (a role can say anything),
 * and the meeting is named before any "before", "after", "for" or "from": "Leave for the interview" is not one.
 */
export function saysMeeting(text: string): boolean {
  if (stepKindOf(text) !== 'interview') return false;
  const said = words(text).replace(/\([^)]*\)/g, ' ');
  if (ABOUT.test(said) || said.split(/[:;–—]|\s-\s/).some((part) => [ERRAND, BOOKING, PHONING, HANDLING].some((not) => not.test(part)))) return false;
  const [named] = said.split(/\b(?:before|after|for|from|about|during|until|regarding)\b/i);
  return new RegExp(String.raw`\b${MEETING}\b`, 'i').test(named);
}

/** Whether a step that follows booking a time is the meeting: it is, unless its words say something to do about it. */
export const meetsAfterBooking = (text: string): boolean => !aroundMeeting(text) && !BOOKING.test(words(text)) && stepKindOf(text) !== 'assessment';

/**
 * Whether a step is the meeting itself, so that he is asked about it once it passed, and finishing it means the round was
 * held. One the application stores is when it is stored as an interview and has its booked time or was made as the
 * meeting: a booking step (made from an invite, no time) is not. One it does not store (a chat wrote it down as a task
 * linked to the job) is when its words say the meeting itself and it is booked from one time to another.
 */
export const isMeeting = (stored: JobStepTask | undefined, task: Pick<TaskLike, 'text' | 'dueTimeStart' | 'dueTimeEnd'>): boolean =>
  stored ? stored.kind === 'interview' && (!!task.dueTimeStart || stored.meeting === true)
    : !!task.dueTimeStart && !!task.dueTimeEnd && saysMeeting(task.text);

// The thread's "## Progress" section is read as a task's is (lib/task-progress.ts, which writes it).
export { parseProgress, type ThreadProgress };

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

/** The next dated step of a job, as OpenClaw, an email or Adamya names it (app/api/jobs/thread/advance.ts). */
export interface JobNextStep {
  text: string;
  /** YYYY-MM-DD, a New York day. */
  dueDate: string;
  /** HH:MM, New York time. */
  dueTimeStart?: string;
  dueTimeEnd?: string;
  kind?: JobStepTask['kind'];
}

/** Who moved a job from one step to the next. */
export type AdvanceBy = 'openclaw' | 'email' | 'adamya';

/**
 * The last time a job moved on: a step finished (with what shows it) and, when it was named, the next one made.
 * `undoable`: the move can still be taken back (POST /api/jobs/thread/advance/undo); not once the next step is done.
 */
export interface ThreadAdvance {
  at: string;
  by: AdvanceBy;
  /** One line: what shows the step is finished (the confirmation email's subject, a confirmation page). */
  proof: string;
  doneTaskId: string;
  doneText: string;
  /** When the finished step ended, as its task records it. */
  doneAt: string;
  /** The step was done before the move, which only set what follows it. */
  already?: true;
  nextTaskId?: string;
  nextText?: string;
  nextDueDate?: string;
  /** "11:00" or "11:00–11:30". */
  nextDueTime?: string;
  /** What the move left the job waiting on, when no dated step follows. */
  waitingOn?: string;
  /**
   * Set when an employer's email about a later round (this label) closed an earlier round's booking step that was
   * still open: that email is not the proof the step was booked, only that it was over.
   */
  laterRound?: string;
  undoable: boolean;
}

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
  /** The last move from one step to the next, for the workspace to show and undo. */
  lastAdvance?: ThreadAdvance;
}

const NEW_YORK_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const localDay = (iso: string | undefined): string | undefined => {
  const at = Date.parse(iso ?? '');
  return Number.isFinite(at) ? NEW_YORK_DAY.format(new Date(at)) : undefined;
};

/**
 * The round a step was made for: the one its invite email was folded into, else the one booked for its due day. A booked
 * meeting whose email's round is at another day is the round of its own day: its booking step was made from an earlier
 * round's email.
 */
function roundOfStep(
  step: { kind: JobStepTask['kind']; gmailMessageId?: string; dueDate?: string; dueTime?: string },
  application: Pick<JobApplicationRecord, 'employerUpdates'>,
  rounds: ProcessView['rounds'],
): string | undefined {
  const thatDay = step.dueDate ? rounds.find((r) => r.kind !== 'oa' && localDay(r.at) === step.dueDate) : undefined;
  if (step.gmailMessageId) {
    const update = (application.employerUpdates ?? []).find((u) => u.gmailMessageId === step.gmailMessageId || u.emailMessageIds?.includes(step.gmailMessageId!));
    const round = update && rounds.find((r) => r.updateIds?.includes(update.id));
    const booked = round && step.kind === 'interview' && step.dueTime && round.at && localDay(round.at) !== step.dueDate ? thatDay : undefined;
    if (round) return (booked ?? round).id;
  }
  if (thatDay) return thatDay.id;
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
  stored?: { adoptedAt?: string; progress?: string; lastAdvance?: StoredAdvance };
  /** The list each open task is on. */
  listTypes?: Record<string, ListType>;
  waiting?: ThreadWaiting;
}): JobThreadView {
  const { process, application, stored } = input;
  const ties = new Map(storedSteps(application).map((step) => [step.taskId, step]));
  const steps: ThreadStep[] = process.tasks.filter((task) => task.via !== 'name').map((task) => {
    const tie = ties.get(task.id);
    const kind: JobStepTask['kind'] = tie?.kind ?? (task.via === 'assessment' || task.via === 'interview' ? task.via : stepKindOf(task.text));
    const roundId = roundOfStep({ kind, gmailMessageId: tie?.gmailMessageId, dueDate: task.dueDate, dueTime: task.dueTime }, application, process.rounds);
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
    ...(stored?.lastAdvance ? { lastAdvance: advanceView(stored.lastAdvance, steps) } : {}),
  };
}

/** The parts of a kept move the view reads (app/api/jobs/thread/store.ts has all of it). */
type StoredAdvance = Omit<ThreadAdvance, 'undoable' | 'nextDueTime' | 'waitingOn'> & { next?: JobNextStep; follows?: { kind: 'wait'; on: string } | { kind: 'nothing' }; receipt?: unknown };

/** The stored move as the workspace shows it. Once the next step is done, the move is no longer taken back. */
function advanceView(
  stored: StoredAdvance,
  steps: ThreadStep[],
): ThreadAdvance {
  const { at, by, proof, doneTaskId, doneText, doneAt, nextTaskId, nextText, nextDueDate, next, follows, laterRound, already } = stored;
  const start = next?.dueTimeStart;
  const nextDueTime = start ? (next?.dueTimeEnd ? `${start}–${next.dueTimeEnd}` : start) : undefined;
  const nextDone = !!nextTaskId && steps.some((step) => step.taskId === nextTaskId && !step.open);
  // Opened again by hand since, and perhaps finished again: that is not the move's to take back (tasks/steps/undo.ts).
  const reopened = steps.some((step) => step.taskId === doneTaskId && step.completedAt !== doneAt);
  return {
    at, by, proof, doneTaskId, doneText, doneAt, ...(already ? { already } : {}),
    ...(nextTaskId ? { nextTaskId } : {}), ...(nextText ? { nextText } : {}),
    ...(nextDueDate ? { nextDueDate } : {}), ...(nextDueTime ? { nextDueTime } : {}),
    ...(follows?.kind === 'wait' ? { waitingOn: follows.on } : {}),
    ...(laterRound ? { laterRound } : {}),
    undoable: (!!stored.receipt || !!nextTaskId || !!follows) && !nextDone && !reopened,
  };
}
