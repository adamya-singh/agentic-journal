import { randomUUID } from 'crypto';
import { endWithMarker, oneLine } from '@/lib/employer-email-notes';
import type { JobApplicationRecord, JobListing, Task } from '@/lib/types';
import { storedSteps } from '@/lib/interviews/thread';
import { taskLink } from '@/lib/task-link';
import { handleDueDateSetup } from '../tasks/due-date-utils';
import { addTaskToCurrent, ensureCurrentSystemThroughToday, refreshActiveDailySnapshots } from '../tasks/current/current-store-utils';
import { readCompletedTaskIndex, readGeneralTasks, writeGeneralTasks } from '../tasks/today/today-store-utils';
import { mutateJobApplicationsStore, readJobApplicationsStore } from './application-store-utils';
import { queueUrgentNotice } from './applications/urgent-email-notify';
import { displayTime, gmailLink, link, localDate } from './assessment-task-utils';
import { readJobListings } from './job-store-utils';
import { endVerificationTry, isVerificationRun, markVerified, VERIFICATION_MAX_TRIES, verificationOverdue, type VerificationFailure } from './verification-utils';

// What becomes of an email verification the worker could not finish: another try, or, once its tries or its day are
// used up, a task for Adamya (made the way an OA task is, assessment-task-utils.ts) and one Telegram message.

const LIST = 'have-to-do' as const;
const DAY_MS = 24 * 60 * 60_000;

function verificationNotes(listing: JobListing, application: JobApplicationRecord): string {
  const { email, problem, attempts, suspicious } = application.verification!;
  const gmail = gmailLink(email);
  return endWithMarker([
    ...(suspicious ? [
      `An email that says it is from **${listing.company}** asks you to verify your email address for your **${listing.positionTitle}** application. It looks suspicious, so OpenClaw opened nothing in it.`,
      '',
      `- **Do this:** do not press anything in that email. Go to ${listing.company}’s own site (start from the job posting), sign in and see whether your email still has to be verified. If it does, ask there for a new verification email.`,
      `- **Why it looks suspicious:** ${problem ?? 'its sender or its link is not the employer’s'}`,
    ] : [
      `**${listing.company}** wants your email address verified before your application for **${listing.positionTitle}** goes on. OpenClaw could not do it.`,
      '',
      `- **Do this:** ${gmail ? link('open the email in Gmail', gmail) : 'open the employer’s email'} and press its verification button. If the link has expired, sign in on the employer’s site and ask for a new one.`,
      `- **Why OpenClaw could not:** ${problem ?? 'it did not get to it in time'}${attempts > 1 ? ` (it tried ${attempts} times)` : ''}`,
    ]),
    `- **Role:** ${listing.positionTitle} at ${listing.company}`,
    ...(listing.link ? [`- **Posting:** ${link('job posting', listing.link)}`] : []),
    `- **Application:** ${link('open in Agentic Journal', `/jobs?application=${encodeURIComponent(listing.id)}`)}`,
    ...(application.submittedAt ? [`- **Applied:** ${displayTime(new Date(application.submittedAt))}`] : []),
    '',
    '**Email**',
    '',
    `- ${[email.subject ? `"${oneLine(email.subject)}"` : undefined, email.from ? `from ${oneLine(email.from)}` : undefined, displayTime(new Date(email.receivedAt))].filter(Boolean).join(' · ')}${gmail ? ` — ${link(suspicious ? 'look at it in Gmail' : 'open in Gmail', gmail)}` : ''}`,
    '',
  ]);
}

/** The verification is Adamya's now: a task due the next day at the top of Current, and one message. */
function askAdamya(application: JobApplicationRecord, listing: JobListing | undefined, now: Date): void {
  const at = now.toISOString();
  const verification = application.verification!;
  verification.status = 'failed';
  verification.resolvedAt = at;
  delete verification.nextRetryAt;
  application.updatedAt = at;
  if (!listing) return;
  try {
    ensureCurrentSystemThroughToday();
    const general = readGeneralTasks(LIST);
    const task: Task = {
      id: randomUUID(),
      text: verification.suspicious
        ? `Check on ${listing.company}’s site if your email must be verified (${listing.positionTitle})`
        : `Verify your email for ${listing.company} (${listing.positionTitle})`,
      notesMarkdown: verificationNotes(listing, application),
      dueDate: localDate(new Date(now.getTime() + DAY_MS)),
    };
    general.tasks.push(task);
    writeGeneralTasks(general, LIST);
    handleDueDateSetup(task.dueDate!, LIST, task);
    addTaskToCurrent(LIST, task.id, 0);
    refreshActiveDailySnapshots();
    verification.taskId = task.id;
    application.stepTasks = [...storedSteps(application), { taskId: task.id, kind: 'other', createdAt: at }];
  } catch (error) {
    console.error('Failed to add the email verification task:', error);
  }
  queueUrgentNotice({
    kind: 'verification-failed', listingId: listing.id, company: listing.company, receivedAt: at,
    ...(verification.problem ? { problem: verification.problem } : {}),
    ...(verification.suspicious ? { suspicious: true } : {}),
    href: verification.taskId ? taskLink(verification.taskId, 'brief') : `/jobs?application=${encodeURIComponent(listing.id)}`,
  }, now);
}

/** A run that did not verify the email reports (or is found dead): tried again later, or handed to Adamya. */
export function verificationTryFailed(application: JobApplicationRecord, listing: JobListing | undefined, failure: VerificationFailure, now: Date): 'retry' | 'asked' {
  if (endVerificationTry(application, failure, now) === 'retry') return 'retry';
  askAdamya(application, listing, now);
  return 'asked';
}

type Due = 'dead-run' | 'too-late' | 'done-by-him' | null;

function dueFor(application: JobApplicationRecord, completed: Record<string, unknown>, now: Date): Due {
  const { verification } = application;
  if (!verification || verification.status === 'verified') return null;
  if (verification.status === 'failed') return verification.taskId && completed[verification.taskId] ? 'done-by-him' : null;
  if (application.status !== 'submitted') return null;
  if (isVerificationRun(application)) return Date.parse(application.lease!.expiresAt) <= now.getTime() ? 'dead-run' : null;
  return verificationOverdue(verification, now) || verification.attempts >= VERIFICATION_MAX_TRIES ? 'too-late' : null;
}

/**
 * The five-minute pass over verifications: a run that died has used a try, one not done within a day goes to Adamya,
 * and one he did himself (its task is done) reads verified. Returns how many changed.
 */
export async function settleVerifications(now = new Date()): Promise<number> {
  const before = readJobApplicationsStore().applications;
  if (!Object.values(before).some((application) => application.verification && application.verification.status !== 'verified')) return 0;
  const completed = readCompletedTaskIndex().tasks;
  if (!Object.values(before).some((application) => dueFor(application, completed, now))) return 0;
  const listings = readJobListings().listings;
  return mutateJobApplicationsStore((store) => {
    let changed = 0;
    for (const application of Object.values(store.applications)) {
      const due = dueFor(application, completed, now);
      if (!due) continue;
      const listing = listings.find((one) => one.id === application.listingId);
      if (due === 'done-by-him') markVerified(application, application.verification!.suspicious ? 'You checked it on the employer’s site.' : 'You did it yourself.', now.toISOString());
      else if (due === 'dead-run') verificationTryFailed(application, listing, { reason: 'The run stopped without saying what happened.', tryAgain: true }, now);
      else verificationTryFailed(application, listing, { reason: application.verification!.problem ?? 'OpenClaw did not get to it within a day.', tryAgain: false }, now);
      changed += 1;
    }
    return changed;
  });
}
