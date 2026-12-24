import { storedSteps, type JobNextStep } from '@/lib/interviews/thread';
import { endWithMarker, notesUnderEmail, oneLine } from '@/lib/employer-email-notes';
import { readInterviews } from '@/lib/interviews/store';
import { deriveRounds, roundName, stepTies } from '@/lib/interviews/view';
import { readExtras } from './overview/store';
import { mutateThreads } from './thread/store';
import { dayAndTime, isMeetingStep, newYorkDayTime, newYorkInstant, recordInterviewScheduled } from './thread/happened';
import { randomUUID } from 'crypto';
import { emailMessageIds } from './email-duplicate-utils';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing, Task } from '@/lib/types';
import { guessNote } from './posting-guess-notes';
import { readGeneralTasks, writeGeneralTasks } from '../tasks/today/today-store-utils';
import { handleDueDateSetup } from '../tasks/due-date-utils';
import {
  addTaskToCurrent,
  ensureCurrentSystemThroughToday,
  refreshActiveDailySnapshots,
} from '../tasks/current/current-store-utils';
import {
  ASSESSMENT_NOTES_MARKER,
  displayTime,
  gmailLink,
  link,
  localDate,
  mergeNotes,
} from './assessment-task-utils';

const LIST_TYPE = 'have-to-do' as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export type InterviewListing = Pick<JobListing, 'id' | 'company' | 'positionTitle' | 'link'>;
/** A step whose time is booked: the meeting itself (or the next step), not booking it. */
export type BookedStep = Pick<JobNextStep, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd' | 'kind'>;

/** Interview emails from the employer, oldest first: invites and every later scheduling note. */
function interviewEmails(application: JobApplicationRecord): JobEmployerUpdate[] {
  return [...(application.employerUpdates ?? [])]
    .filter((update) => update.source === 'email' && update.stage === 'interview')
    .sort((first, second) => Date.parse(first.receivedAt) - Date.parse(second.receivedAt));
}

/** Where an email is among them, by its id or the id of a copy folded into it; -1 when it is not. */
const emailIndex = (emails: JobEmployerUpdate[], gmailMessageId: string | undefined) =>
  gmailMessageId ? emails.findIndex((email) => emailMessageIds(email).includes(gmailMessageId)) : -1;

/**
 * The interview rounds of an application as its Interviews page has them (lib/interviews/view.ts), so that a step and
 * its round agree on which emails are theirs. A store that will not read leaves the emails' own words and times.
 */
function roundsOf(application: JobApplicationRecord) {
  const read = <T>(from: () => T): T | undefined => { try { return from(); } catch { return undefined; } };
  const all = read(() => readExtras().milestones[application.listingId]) ?? [];
  const stored = read(() => readInterviews().processes.find((one) => one.listingId === application.listingId)?.rounds);
  return deriveRounds(application.employerUpdates ?? [], all.filter((m) => !all.some((n) => n.supersedes === m.id)), stepTies(application), stored)
    .filter((round) => round.updateIds?.length && !round.id.startsWith('oa-'));
}

/**
 * The emails of one round, from the one at `start` on: they stop where the next round begins, by its name or because
 * this one was over by then, so a round never takes a later round's name or emails.
 */
function roundRun(application: JobApplicationRecord, emails: JobEmployerUpdate[], start: number): JobEmployerUpdate[] {
  const first = emails[start];
  const round = first && roundsOf(application).find((one) => one.updateIds!.includes(first.id));
  return emails.slice(start).filter((email) => email === first || round?.updateIds!.includes(email.id));
}

/**
 * Whether an email is about another round than the one a step was made for, and whether that one was `over` when it
 * came. Null when it cannot be told: a step tied to no email, an email that is not on the application.
 */
export function otherRoundThan(application: JobApplicationRecord, taskId: string, email: Pick<JobEmployerUpdate, 'gmailMessageId' | 'receivedAt'>): { over: boolean } | false | null {
  const emails = interviewEmails(application);
  const made = emails[emailIndex(emails, storedSteps(application).find((step) => step.taskId === taskId)?.gmailMessageId)];
  const that = emails[emailIndex(emails, email.gmailMessageId)];
  if (!made || !that) return null;
  const rounds = roundsOf(application);
  const its = rounds.find((round) => round.updateIds!.includes(made.id));
  if (!its || its.updateIds!.includes(that.id)) return false;
  return { over: its.overAt !== undefined && its.overAt < Date.parse(email.receivedAt) };
}

/**
 * The emails of the open task's round, from the invite it was made for. `all`: every email since that invite, a
 * later round's too, as the task's notes list them (the next round's details are kept with the open step).
 */
function taskEmails(application: JobApplicationRecord, all = false): JobEmployerUpdate[] {
  const emails = interviewEmails(application);
  const start = emailIndex(emails, application.interviewTask?.gmailMessageId);
  return start === -1 ? emails.slice(-1) : all ? emails.slice(start) : roundRun(application, emails, start);
}

export const roundOf = (emails: JobEmployerUpdate[]) => roundName(emails.map((email) => email.interviewRound));

/** The round the open interview task's emails name, if any ("Pre-screen"). */
export const interviewRoundOf = (application: JobApplicationRecord): string | undefined => roundOf(taskEmails(application));

/** The emails of the round a step was made for (from the email its step is tied to); none for a step tied to none. */
export function stepRoundEmails(application: JobApplicationRecord, taskId: string): JobEmployerUpdate[] {
  const emails = interviewEmails(application);
  const start = emailIndex(emails, storedSteps(application).find((step) => step.taskId === taskId)?.gmailMessageId);
  return start === -1 ? [] : roundRun(application, emails, start);
}

/** The round a step was made for, named by the emails of that round only; undefined when it cannot be told. */
export const stepRoundOf = (application: JobApplicationRecord, taskId: string): string | undefined =>
  roundOf(stepRoundEmails(application, taskId));

/**
 * The notes of an interview step. `booked`: the step is the meeting (or a later dated step) with its time stated,
 * so there is nothing left to book and no time to record by hand. `step`: a step beside the one later emails refresh
 * (another round's), whose notes hold its own round's emails only.
 */
export function buildInterviewNotes(listing: InterviewListing, application: JobApplicationRecord, booked?: BookedStep, step?: string): string {
  const emails = step ? stepRoundEmails(application, step) : taskEmails(application, true);
  const invitation = emails[0];
  // Named by its own round's emails only: a later round's email listed here never names it.
  const round = roundOf(step ? emails : taskEmails(application));
  const gmail = invitation ? gmailLink(invitation) : undefined;
  const facts = [
    booked
      ? `- **Booked:** ${dayAndTime(booked)}${booked.dueTimeStart ? ' (New York time)' : ''}`
      : `- **Reply to book a time:** ${gmail ? link('open the invite in Gmail', gmail) : 'use the invitation email'}`,
    ...(round ? [`- **Round:** ${oneLine(round)}`] : []),
    `- **Role:** ${listing.positionTitle} at ${listing.company}`,
    ...guessNote(application, 'interview'),
    ...(listing.link ? [`- **Posting:** ${link('job posting', listing.link)}`] : []),
    `- **Application:** ${link('open in Agentic Journal', `/jobs?application=${encodeURIComponent(listing.id)}`)}`,
    ...(application.submittedAt ? [`- **Applied:** ${displayTime(new Date(application.submittedAt))}`] : []),
    ...(invitation ? [`- **Invited:** ${displayTime(new Date(invitation.receivedAt))}`] : []),
    ...(booked ? [] : ['- Once it is booked, record the time on the Jobs overview so it shows as an upcoming interview.']),
  ];
  const emailLines = emails.flatMap((email) => {
    const emailGmail = gmailLink(email);
    const heading = [
      email.subject ? `"${oneLine(email.subject)}"` : undefined,
      email.from ? `from ${oneLine(email.from)}` : undefined,
      displayTime(new Date(email.receivedAt)),
    ].filter(Boolean).join(' · ');
    return [
      `- ${heading}${emailGmail ? ` — ${link('open in Gmail', emailGmail)}` : ''}`,
      ...(email.summary ? [`  - ${oneLine(email.summary)}`] : []),
      ...notesUnderEmail(email.notes),
    ];
  });
  const heading = !booked
    ? `Interview invite from **${listing.company}** for **${listing.positionTitle}**.`
    : (booked.kind ?? 'interview') === 'interview'
      ? `Interview with **${listing.company}** for **${listing.positionTitle}**.`
      : `Next step with **${listing.company}** for **${listing.positionTitle}**.`;
  return endWithMarker([
    heading,
    '',
    ...facts,
    ...(emailLines.length > 0 ? ['', '**Emails**', '', ...emailLines] : []),
    '',
  ]);
}

/** The task is for a meeting with a booked time, and that time was over before `at`. */
export function heldBefore(task: Task, at: string): boolean {
  const time = task.dueTimeEnd ?? task.dueTimeStart;
  if (!task.dueDate || !time) return false;
  const ended = new Date(`${task.dueDate}T${time}:00`).getTime();
  return Number.isFinite(ended) && ended < Date.parse(at);
}

/**
 * The new step joins its job's thread (lib/interviews/thread.ts). A job whose earlier steps are all finished has
 * nothing kept under a step's own id, so its thread starts here; one with a step still open keeps opening the old
 * way until it is adopted by hand (POST /api/jobs/thread), which moves that step's chats over.
 */
export function joinThread(listingId: string, taskId: string, earlier: string[], openTasks: Task[], now: string): void {
  try {
    mutateThreads((threads) => {
      const thread = threads[listingId] ?? {};
      if (!thread.adoptedAt && earlier.some((id) => openTasks.some((task) => task.id === id))) return;
      if (!thread.adoptedAt) thread.adoptedAt = now;
      thread.steps = [...new Set([...(thread.steps ?? []), ...earlier, taskId])];
      threads[listingId] = thread;
    });
  } catch (error) {
    // The task is made either way; it opens as a task of its own until the thread is adopted.
    console.error('Interview task: could not join its job thread:', error);
  }
}

export function openInterviewTask(application: JobApplicationRecord, tasks: Task[]): Task | undefined {
  const taskId = application.interviewTask?.taskId;
  return taskId ? tasks.find((task) => task.id === taskId) : undefined;
}

/** What a meeting step's notes say is booked; none for a booking step. */
export const bookedOf = (application: JobApplicationRecord, task: Task): BookedStep | undefined =>
  isMeetingStep(application, task) && task.dueDate
    ? { kind: 'interview', dueDate: task.dueDate, ...(task.dueTimeStart ? { dueTimeStart: task.dueTimeStart } : {}), ...(task.dueTimeEnd ? { dueTimeEnd: task.dueTimeEnd } : {}) }
    : undefined;

/**
 * Brings the notes of the job's open interview steps up to date with what its emails now say, and nothing else: no
 * step moves, and what he wrote under the marker is kept. A step beside the one later emails refresh is left alone
 * when it holds no generated block or is tied to no email.
 */
export function refreshInterviewNotes(application: JobApplicationRecord, listing: InterviewListing): void {
  const general = readGeneralTasks(LIST_TYPE);
  const pointer = openInterviewTask(application, general.tasks);
  let changed = false;
  for (const step of storedSteps(application)) {
    const task = step.kind === 'interview' ? general.tasks.find((one) => one.id === step.taskId) : undefined;
    if (!task) continue;
    if (task !== pointer && !(task.notesMarkdown?.includes(ASSESSMENT_NOTES_MARKER) && stepRoundEmails(application, task.id).length)) continue;
    const notes = mergeNotes(buildInterviewNotes(listing, application, bookedOf(application, task), task === pointer ? undefined : task.id), task.notesMarkdown);
    if (notes === task.notesMarkdown) continue;
    task.notesMarkdown = notes;
    changed = true;
  }
  if (!changed) return;
  writeGeneralTasks(general, LIST_TYPE);
  refreshActiveDailySnapshots();
}

/**
 * The booked time an email states, as a New York day and times. The end is kept only when it falls later on the
 * same day; an unknown end stays unknown.
 */
export function emailBookedTime(email: Pick<JobEmployerUpdate, 'interviewAt' | 'interviewEndsAt'>): Pick<JobNextStep, 'dueDate' | 'dueTimeStart' | 'dueTimeEnd'> | null {
  const start = newYorkDayTime(email.interviewAt);
  if (!start) return null;
  const end = newYorkDayTime(email.interviewEndsAt);
  return { dueDate: start.day, dueTimeStart: start.time, ...(end && end.day === start.day && end.time > start.time ? { dueTimeEnd: end.time } : {}) };
}

/** A booked time was still to come when the email came. */
export const upcoming = (time: Pick<JobNextStep, 'dueDate' | 'dueTimeStart'>, receivedAt: string) =>
  newYorkInstant(time.dueDate, time.dueTimeStart ?? '23:59').getTime() > Date.parse(receivedAt);

/** "Attend Oracle pre-screen (Software Engineer)": the meeting step, named as its booking step was. */
export const meetingText = (listing: InterviewListing, round: string | undefined) =>
  `Attend ${listing.company} ${round ? round.toLowerCase() : 'interview'} (${listing.positionTitle})`;

/**
 * Puts an employer's interview invite at the top of Current as a have-to-do
 * task due the day after it arrived: booking the time is on Adamya, and an
 * auto-applied stage change alone tells him nothing. One open task per
 * application; a later email (a reschedule, the next round's details) while
 * it is open refreshes its notes, and the next invite after it is done gets a
 * new one. An open task whose booked time passed before this email came is
 * that round's, already held: the email is about the next round and gets its
 * own task, whether or not he has marked the last one done yet. So is an open booking step whose round is known to
 * have been over by then (its time was only kept in the casebook, or on the Jobs overview).
 * `alongside`: the email is another round's, booked while the open step's meeting is still to come
 * (thread/advance.ts decides): it gets its own step beside that one, which is left as it is.
 * Returns true when a task was created.
 */
export function ensureInterviewTask(
  application: JobApplicationRecord,
  listing: InterviewListing,
  invitation: Pick<JobEmployerUpdate, 'gmailMessageId' | 'receivedAt' | 'interviewAt' | 'interviewEndsAt'>,
  now: string,
  opts: { alongside?: boolean } = {},
): boolean {
  ensureCurrentSystemThroughToday();
  const general = readGeneralTasks(LIST_TYPE);
  const open = openInterviewTask(application, general.tasks);
  // An invite that already carries its time (the employer booked it) has nothing to book: its step is the meeting.
  const time = emailBookedTime(invitation);
  // A time that was already over when the email came starts nothing new.
  const next = open && !open.dueTimeStart && !(time && !upcoming(time, invitation.receivedAt)) ? otherRoundThan(application, open.id, invitation) : null;
  if (open && !opts.alongside && !heldBefore(open, invitation.receivedAt) && !(next && next.over)) {
    const notes = mergeNotes(buildInterviewNotes(listing, application, bookedOf(application, open)), open.notesMarkdown);
    if (notes === open.notesMarkdown) return false;
    open.notesMarkdown = notes;
    writeGeneralTasks(general, LIST_TYPE);
    refreshActiveDailySnapshots();
    return false;
  }
  // A copy of an email is folded into the first one, so compare by that one.
  const stored = interviewEmails(application).find((email) =>
    invitation.gmailMessageId && emailMessageIds(email).includes(invitation.gmailMessageId));
  const inviteId = stored?.gmailMessageId ?? invitation.gmailMessageId;
  // Already turned into a task that has since been done or removed.
  if (inviteId && application.interviewTask?.gmailMessageId === inviteId) return false;
  // The round this invite's own emails name: a later round's email never names it.
  const emails = interviewEmails(application);
  const at = emailIndex(emails, inviteId);
  const round = roundOf(at !== -1
    ? roundRun(application, emails, at)
    : roundRun(application, emails.filter((email) => Date.parse(email.receivedAt) >= Date.parse(invitation.receivedAt)), 0));
  // Read before the pointer moves on: an application from before steps were kept holds its last task only there.
  const earlier = storedSteps(application);
  application.interviewTask = {
    taskId: randomUUID(),
    createdAt: now,
    ...(inviteId ? { gmailMessageId: inviteId } : {}),
  };
  application.stepTasks = [...earlier, { ...application.interviewTask, kind: 'interview', ...(time ? { meeting: true } : {}) }];
  joinThread(application.listingId, application.interviewTask.taskId, earlier.map((step) => step.taskId), general.tasks, now);
  const received = new Date(invitation.receivedAt);
  const task: Task = time
    ? {
      id: application.interviewTask.taskId,
      text: meetingText(listing, round),
      notesMarkdown: buildInterviewNotes(listing, application, { ...time, kind: 'interview' }),
      ...time,
    }
    : {
      id: application.interviewTask.taskId,
      text: `Schedule ${listing.company} ${round ? round.toLowerCase() : 'interview'} (${listing.positionTitle})`,
      notesMarkdown: buildInterviewNotes(listing, application),
      ...(Number.isNaN(received.getTime()) ? {} : { dueDate: localDate(new Date(received.getTime() + DAY_MS)) }),
    };
  general.tasks.push(task);
  writeGeneralTasks(general, LIST_TYPE);
  if (task.dueDate) handleDueDateSetup(task.dueDate, LIST_TYPE, task);
  addTaskToCurrent(LIST_TYPE, task.id, 0);
  refreshActiveDailySnapshots();
  if (time?.dueTimeStart) recordInterviewScheduled(application.listingId, task.id, newYorkInstant(time.dueDate, time.dueTimeStart), new Date(now), round ?? '');
  return true;
}
