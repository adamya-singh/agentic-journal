import type { JobApplicationRecord, JobApplicationsStoreData, JobEmployerUpdate, JobListing, Task } from '@/lib/types';
import { listingIdOf, storedSteps } from '@/lib/interviews/thread';
import { companyKey } from '@/lib/job-wide-net';
import type { PostingGuessView } from '@/lib/posting-guess';
import { readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '../tasks/today/today-store-utils';
import { handleDueDateSetup } from '../tasks/due-date-utils';
import { refreshActiveDailySnapshots } from '../tasks/current/current-store-utils';
import { removeTask } from '../tasks/remove/remove';
import { materializeJobApplication, readJobApplicationsStore } from './application-store-utils';
import { withdrawAssessmentCompletion } from './assessment-completion-utils';
import { ASSESSMENT_NOTES_MARKER, currentAssessment, ensureAssessmentTask, mergeNotes, syncAssessmentTask } from './assessment-task-utils';
import { emailMessageIds, foldEmployerEmail, sameEmployerEmail } from './email-duplicate-utils';
import { restage } from './email-update-utils';
import { bookedOf, buildInterviewNotes, joinThread, openInterviewTask } from './interview-task-utils';
import { readJobListings } from './job-store-utils';
import { guessedOthers, guessKindOf, openGuesses, postingName, type GuessKind } from './posting-guess-notes';
import { interviewEmailArrived } from './thread/advance';
import { newYorkInstant, recordInterviewCompleted, recordInterviewScheduled, withdrawInterviewScheduled } from './thread/happened';
import { mutateThreads } from './thread/store';

// An assessment, interview or offer email from a company he surely applied to, about a posting that is not sure
// (Roblox names no role and he has several applications there). It is acted on at once on the best guess, says which
// other postings it could be, and is confirmed or moved later: by Adamya in the application window, or by OpenClaw
// when he asks it to from the task's workspace (POST /api/jobs/applications/email-updates, confirm-posting and
// move-posting).

const LIST = 'have-to-do' as const;
export type SettledBy = 'adamya' | 'openclaw';

/** A request about a posting that cannot be done; the message says why. */
export class PostingGuessError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

/**
 * The postings an email could be for, the best guess first, when the company is certain: every one the agent named
 * is a posting he applied to, all at one company. Null when it is not certain, or none was named. The Journal
 * decides this from its own postings; the agent's word on the company is not taken.
 */
export function certainCompanyPostings(
  email: { listingId?: string; alternatives: string[] }, trackable: (listingId: string) => JobListing | undefined,
): JobListing[] | null {
  const named = [...new Set([email.listingId, ...email.alternatives].filter((id): id is string => !!id))].map(trackable);
  const postings = named.filter((listing): listing is JobListing => !!listing);
  if (postings.length === 0 || postings.length < named.length) return null;
  const company = companyKey(postings[0].company);
  return company && postings.every((listing) => companyKey(listing.company) === company) ? postings : null;
}

/** His applied postings at the same company as `listing`, itself left out. */
export const otherPostingsThere = (listing: JobListing, listings: JobListing[], trackable: (listingId: string) => JobListing | undefined): JobListing[] =>
  listings.filter((one) => one.id !== listing.id
    && companyKey(one.company) === companyKey(listing.company) && trackable(one.id));

// ───────────── what the workspace asks ─────────────

/** The guess a task (or a job's thread, "job-<listingId>") stands on; null once it is settled, and for any other task. */
export function postingGuessOf(taskId: string): PostingGuessView | null {
  const { applications } = readJobApplicationsStore();
  const threadOf = listingIdOf(taskId);
  let found: { application: JobApplicationRecord; kind: GuessKind } | undefined;
  for (const application of threadOf ? [applications[threadOf]].filter(Boolean) : Object.values(applications)) {
    const kinds: GuessKind[] = threadOf
      ? ['interview', 'offer', 'assessment']
      : storedSteps(application).filter((step) => step.taskId === taskId && step.kind !== 'other').map((step) => step.kind as GuessKind);
    const kind = kinds.find((one) => openGuesses(application, one).length > 0);
    if (kind) { found = { application, kind }; break; }
  }
  if (!found) return null;
  const listings = readJobListings().listings;
  const listing = listings.find((one) => one.id === found.application.listingId);
  const others = guessedOthers(found.application, found.kind, listings);
  if (!listing || others.length === 0) return null;
  const among = [listing, ...others];
  return {
    listingId: listing.id,
    updateId: openGuesses(found.application, found.kind)[0].id,
    kind: found.kind,
    company: listing.company,
    role: postingName(listing, among),
    others: others.map((one) => ({ listingId: one.id, role: postingName(one, among) })),
  };
}

// ───────────── settling it ─────────────

type Store = Pick<JobApplicationsStoreData, 'applications' | 'emailUpdates'>;

function emailOn(store: Store, listingId: string, updateId: string): { application: JobApplicationRecord; update: JobEmployerUpdate } {
  const application = store.applications[listingId];
  const update = application?.employerUpdates?.find((one) => one.id === updateId);
  if (!application || !update || update.source !== 'email') throw new PostingGuessError('That employer email was not found on that posting', 404);
  return { application, update };
}

/** The emails that go with one: a guess is settled with the other open guesses of its kind there (they share a task). */
function togetherWith(application: JobApplicationRecord, update: JobEmployerUpdate): JobEmployerUpdate[] {
  const kind = guessKindOf(update);
  return update.postingGuess && !update.postingGuess.settled && kind ? openGuesses(application, kind) : [update];
}

/** It is this posting: the question is over, and the task's notes no longer ask it. */
export function confirmPosting(store: Store, listings: JobListing[], input: { listingId: string; updateId: string; by: SettledBy }, now: string): JobApplicationRecord {
  const { application, update } = emailOn(store, input.listingId, input.updateId);
  const listing = listings.find((one) => one.id === input.listingId);
  for (const one of togetherWith(application, update)) {
    if (one.postingGuess && !one.postingGuess.settled) one.postingGuess.settled = { as: 'confirmed', at: now, by: input.by };
  }
  application.updatedAt = now;
  if (listing) refreshNotes(application, listing);
  return application;
}

function refreshNotes(application: JobApplicationRecord, listing: JobListing): void {
  syncAssessmentTask(application, listing);
  const general = readGeneralTasks(LIST);
  const task = openInterviewTask(application, general.tasks);
  if (!task) return;
  const notes = mergeNotes(buildInterviewNotes(listing, application, bookedOf(application, task)), task.notesMarkdown);
  if (notes === task.notesMarkdown) return;
  task.notesMarkdown = notes;
  writeGeneralTasks(general, LIST);
  refreshActiveDailySnapshots();
}

export interface MovedPosting {
  from: JobApplicationRecord;
  to: JobApplicationRecord;
  stageChanged: boolean;
  /** What the move could not take along, in one sentence for whoever asked. */
  left?: string;
}

/**
 * The email is about another posting at the same company: it leaves this one, both stages follow their own emails
 * again (and queue their Simplify moves), and the task it made goes with it, its id, date, workspace and his own
 * notes kept. An interview's steps join the other job's thread; the chats and progress kept under the first job's
 * thread stay there.
 */
export function movePosting(
  store: JobApplicationsStoreData, listings: JobListing[],
  input: { listingId: string; updateId: string; toListingId: string; by: SettledBy }, now: string,
): MovedPosting {
  const { application: from, update } = emailOn(store, input.listingId, input.updateId);
  const listingFrom = listings.find((one) => one.id === input.listingId);
  const listingTo = listings.find((one) => one.id === input.toListingId);
  if (!listingFrom || !listingTo) throw new PostingGuessError('Job posting not found', 404);
  if (listingFrom.id === listingTo.id) throw new PostingGuessError('The email is already on that posting; confirm it instead');
  if (companyKey(listingFrom.company) !== companyKey(listingTo.company)) {
    throw new PostingGuessError(`${listingTo.company} is not ${listingFrom.company}: an email only moves between postings of one company`);
  }
  const to = materializeJobApplication(store, listingTo.id);
  const kind = guessKindOf(update);
  const moved = togetherWith(from, update);
  from.employerUpdates = from.employerUpdates!.filter((one) => !moved.includes(one));
  if (from.employerUpdates.length === 0) delete from.employerUpdates;
  for (const one of moved) {
    const others = [...new Set([from.listingId, ...(one.postingGuess?.others ?? [])])].filter((id) => id !== to.listingId);
    one.postingGuess = { others, settled: { as: 'moved', at: now, by: input.by, from: from.listingId } };
    const copy = to.employerUpdates?.find((other) => other.source === 'email' && sameEmployerEmail(other, one));
    if (copy) foldEmployerEmail(copy, one);
    else to.employerUpdates = [...(to.employerUpdates ?? []), one];
    for (const id of emailMessageIds(one)) if (store.emailUpdates.processed[id]) store.emailUpdates.processed[id].listingId = to.listingId;
  }
  const fromChanged = restage(from, now);
  const toChanged = restage(to, now);
  let left: string | undefined;
  if (kind === 'assessment') moveAssessment(Object.values(store.applications), from, to, listings, listingFrom, listingTo, now);
  if (kind === 'interview') left = moveInterview(from, to, listingFrom, listingTo, moved, now);
  return { from, to, stageChanged: fromChanged || toChanged, ...(left ? { left } : {}) };
}

/** "Complete Roblox OA (Backend Engineer)" for the other posting; words he changed himself are left as they are. */
function retitled(task: Task, from: JobListing, to: JobListing): string {
  const role = `(${from.positionTitle})`;
  return task.text.endsWith(role) ? `${task.text.slice(0, -role.length)}(${to.positionTitle})` : task.text;
}

/** Changes an open task in place, with the due-date bookkeeping an edit gets. */
function editTask(taskId: string, change: (task: Task) => void): void {
  const general = readGeneralTasks(LIST);
  const task = general.tasks.find((one) => one.id === taskId);
  if (!task) return;
  const previous = { ...task };
  change(task);
  writeGeneralTasks(general, LIST);
  if (task.dueDate) handleDueDateSetup(task.dueDate, LIST, task, previous);
  refreshActiveDailySnapshots();
}

const withoutStep = (application: JobApplicationRecord, taskIds: ReadonlySet<string>) => {
  const kept = (application.stepTasks ?? []).filter((step) => !taskIds.has(step.taskId));
  if (kept.length) application.stepTasks = kept; else delete application.stepTasks;
};

function moveAssessment(
  applications: JobApplicationRecord[], from: JobApplicationRecord, to: JobApplicationRecord,
  listings: JobListing[], listingFrom: JobListing, listingTo: JobListing, now: string,
): void {
  const own = () => { if (to.employerStage === 'assessment') ensureAssessmentTask(to, listingTo, now); else syncAssessmentTask(to, listingTo); };
  const pointer = from.assessmentTask;
  // Another invitation of its own is left there: the task stays with it.
  if (!pointer || currentAssessment(from).invitation) {
    syncAssessmentTask(from, listingFrom);
    own();
    return;
  }
  const step = storedSteps(from).find((one) => one.taskId === pointer.taskId)!;
  delete from.assessmentTask;
  withoutStep(from, new Set([pointer.taskId]));
  // One OA for several postings is one task: it stays for the others.
  const sharing = applications.filter((one) => one !== from && one.assessmentTask?.taskId === pointer.taskId);
  if (sharing.length > 0) {
    for (const one of sharing) {
      const listing = listings.find((candidate) => candidate.id === one.listingId);
      if (listing) syncAssessmentTask(one, listing);
    }
    if (!sharing.includes(to)) own();
    return;
  }
  const open = readGeneralTasks(LIST).tasks;
  const task = open.find((one) => one.id === pointer.taskId);
  if (to.assessmentTask && open.some((one) => one.id === to.assessmentTask!.taskId)) {
    // The other posting has its own open OA task: one is enough, and what he wrote on this one goes to it.
    own();
    const his = task?.notesMarkdown?.split(ASSESSMENT_NOTES_MARKER)[1]?.trim();
    if (his) editTask(to.assessmentTask.taskId, (one) => { one.notesMarkdown = `${one.notesMarkdown ?? ''}\n\n${his}`.trim(); });
    if (task) removeTask(task.id, LIST, { recursive: true });
    return;
  }
  // Already done: its "assessment completed" is recorded on the right posting by the next five-minute pass.
  withdrawAssessmentCompletion(pointer.taskId);
  to.assessmentTask = pointer;
  to.stepTasks = [...storedSteps(to).filter((one) => one.taskId !== step.taskId), step];
  editTask(pointer.taskId, (one) => { one.text = retitled(one, listingFrom, listingTo); });
  syncAssessmentTask(to, listingTo);
}

function moveInterview(
  from: JobApplicationRecord, to: JobApplicationRecord, listingFrom: JobListing, listingTo: JobListing, moved: JobEmployerUpdate[], now: string,
): string | undefined {
  const ids = new Set(moved.flatMap(emailMessageIds));
  const steps = storedSteps(from).filter((step) => step.kind === 'interview' && step.gmailMessageId && ids.has(step.gmailMessageId));
  if (steps.length === 0) {
    // The email only changed a step the first posting already had (its time, say): the other posting gets its own.
    for (const one of moved) interviewEmailArrived(to, listingTo, one, now);
    return `The interview step ${listingFrom.positionTitle} already had stays there; if this email gave it its time, take that move back with Undo in that job’s workspace.`;
  }
  const stepIds = new Set(steps.map((step) => step.taskId));
  const pointer = from.interviewTask && stepIds.has(from.interviewTask.taskId) ? from.interviewTask : undefined;
  withoutStep(from, stepIds);
  if (pointer) {
    delete from.interviewTask;
    const before = storedSteps(from).findLast((step) => step.kind === 'interview');
    if (before) from.interviewTask = { taskId: before.taskId, createdAt: before.createdAt, ...(before.gmailMessageId ? { gmailMessageId: before.gmailMessageId } : {}) };
  }
  const { tasks } = readGeneralTasks(LIST);
  const earlier = storedSteps(to);
  to.stepTasks = [...earlier, ...steps].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (pointer && !openInterviewTask(to, tasks)) to.interviewTask = pointer;
  // The steps leave the first job's thread, and the move that made the last of them goes with them.
  let lastAdvance: Parameters<Parameters<typeof mutateThreads>[0]>[0][string]['lastAdvance'];
  mutateThreads((threads) => {
    const thread = threads[from.listingId];
    if (!thread) return;
    thread.steps = (thread.steps ?? []).filter((id) => !stepIds.has(id));
    if (thread.lastAdvance && stepIds.has(thread.lastAdvance.doneTaskId)) { lastAdvance = thread.lastAdvance; delete thread.lastAdvance; }
  });
  const finished = readCompletedTaskIndex().tasks;
  for (const step of steps) {
    joinThread(to.listingId, step.taskId, earlier.map((one) => one.taskId), tasks, now);
    withdrawInterviewScheduled(from.listingId, step.taskId);
    const done = finished[step.taskId];
    // Only a held meeting has a "completed" to withdraw; it is recorded again on the right job.
    if (done && withdrawAssessmentCompletion(step.taskId) > 0) recordInterviewCompleted(to.listingId, step.taskId, done.completedAt);
    const task = tasks.find((one) => one.id === step.taskId) ?? done;
    if (step.meeting && task?.dueDate && task.dueTimeStart) {
      recordInterviewScheduled(to.listingId, step.taskId, newYorkInstant(task.dueDate, task.dueTimeStart), new Date(now), moved.findLast((one) => one.interviewRound)?.interviewRound ?? '');
    }
    editTask(step.taskId, (one) => {
      one.text = retitled(one, listingFrom, listingTo);
      if (to.interviewTask?.taskId === one.id) one.notesMarkdown = mergeNotes(buildInterviewNotes(listingTo, to, bookedOf(to, one)), one.notesMarkdown);
    });
  }
  if (lastAdvance) mutateThreads((threads) => { const thread = (threads[to.listingId] ??= {}); thread.lastAdvance ??= lastAdvance; });
  return undefined;
}
