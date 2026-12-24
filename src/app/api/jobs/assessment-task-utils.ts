import { randomUUID } from 'crypto';
import { emailMessageIds, sameEmployerEmail, foldEmployerEmail } from './email-duplicate-utils';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing, Task } from '@/lib/types';
import { EMAIL_NOTES_MARKER, endWithMarker, notesUnderEmail, oneLine, SHARED_ASSESSMENT_HEADING } from '@/lib/employer-email-notes';
import { guessNote } from './posting-guess-notes';
import { readGeneralTasks, writeGeneralTasks, removeTaskIdsFromTodayOverrides } from '../tasks/today/today-store-utils';
import { handleDueDateSetup } from '../tasks/due-date-utils';
import {
  addTaskToCurrent,
  removeTaskIdsFromCurrent,
  ensureCurrentSystemThroughToday,
  refreshActiveDailySnapshots,
} from '../tasks/current/current-store-utils';

const LIST_TYPE = 'have-to-do' as const;
// Everything above this line is regenerated as new details arrive; notes the
// user adds below it are kept.
export const ASSESSMENT_NOTES_MARKER = EMAIL_NOTES_MARKER;

type AssessmentListing = Pick<JobListing, 'id' | 'company' | 'positionTitle' | 'link'>;

// Task due dates are local calendar days, like everything else in the journal.
export const localDate = (date: Date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
export const displayTime = (date: Date) =>
  date.toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: 'America/New_York',
  });
const validDate = (value: string | undefined) => {
  const date = value ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
};
// Angle brackets keep parentheses and spaces in a URL from ending the link.
export const link = (label: string, url: string) => `[${label}](<${url.replace(/[<>\s]/g, encodeURIComponent)}>)`;

/** The inbox the email agent reads; links open in that account rather than the browser's first one. */
export function gmailLink(update: Pick<JobEmployerUpdate, 'gmailMessageId' | 'gmailThreadId'>): string | undefined {
  const id = update.gmailThreadId ?? update.gmailMessageId;
  if (!id) return undefined;
  const account = process.env.JOB_EMAIL_GMAIL_ACCOUNT?.trim();
  return account
    ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/${id}`
    : `https://mail.google.com/mail/u/0/#all/${id}`;
}

/**
 * The emails about the current assessment: the newest invitation that moved
 * the application into assessment, plus every later assessment reminder.
 */
function assessmentEmails(application: JobApplicationRecord): JobEmployerUpdate[] {
  const updates = [...(application.employerUpdates ?? [])].sort((first, second) =>
    first.receivedAt.localeCompare(second.receivedAt));
  const start = updates.findLastIndex((update) => update.stage === 'assessment');
  if (start === -1) return [];
  return updates
    .slice(start)
    .filter((update) => update.stage === 'assessment' || update.eventKind === 'assessment-reminder');
}

/** Later emails win: a reminder can carry a new deadline or the link. */
function latest<K extends keyof JobEmployerUpdate>(emails: JobEmployerUpdate[], key: K) {
  return emails.findLast((email) => email[key] !== undefined && email[key] !== '')?.[key];
}

/** What the emails say about the current assessment: the link, platform, type, deadline and invitation. */
export function currentAssessment(application: JobApplicationRecord) {
  const emails = assessmentEmails(application);
  return {
    url: latest(emails, 'assessmentUrl'),
    provider: latest(emails, 'provider'),
    assessmentType: latest(emails, 'assessmentType'),
    deadline: latest(emails, 'deadline'),
    invitation: emails[0] as JobEmployerUpdate | undefined,
  };
}

export function buildAssessmentNotes(listing: AssessmentListing, application: JobApplicationRecord): string {
  const emails = assessmentEmails(application);
  const assessmentType = latest(emails, 'assessmentType');
  const provider = latest(emails, 'provider');
  const deadline = validDate(latest(emails, 'deadline'));
  const window = emails.findLast(email => email.deadline)?.deadlineWindow;
  const assessmentUrl = latest(emails, 'assessmentUrl');
  const invitation = emails[0];

  const facts = [
    assessmentUrl ? `- **Start the assessment:** ${link('open the OA', assessmentUrl)}` : '- **Start the assessment:** use the link in the invitation email',
    `- **Deadline:** ${deadline ? window && window.unit !== 'hours'
      ? `${localDate(deadline)} (${window.count} ${window.unit.replace('-', ' ')} from invitation; no clock time stated${window.unit === 'business-days' ? '; weekends excluded' : ''})`
      : displayTime(deadline) : 'not stated in the email'}`,
    ...(assessmentType ? [`- **Type:** ${oneLine(assessmentType)}`] : []),
    ...(provider ? [`- **Platform:** ${oneLine(provider)}`] : []),
    `- **Role:** ${listing.positionTitle} at ${listing.company}`,
    ...guessNote(application, 'assessment'),
    ...(listing.link ? [`- **Posting:** ${link('job posting', listing.link)}`] : []),
    `- **Application:** ${link('open in Agentic Journal', `/jobs?application=${encodeURIComponent(listing.id)}`)}`,
    ...(application.submittedAt ? [`- **Applied:** ${displayTime(new Date(application.submittedAt))}`] : []),
    ...(invitation ? [`- **Invited:** ${displayTime(new Date(invitation.receivedAt))}`] : []),
  ];

  const preview = application.assessmentTask?.preview;
  const previewLines = preview && preview.url === assessmentUrl && (preview.status === 'saved' || preview.status === 'blocked')
    ? [
      '',
      `**${preview.status === 'saved' ? 'What the OA page shows' : 'OpenClaw could not see the assessment'}** (OpenClaw opened the link without starting it${preview.at ? `, ${displayTime(new Date(preview.at))}` : ''})`,
      '',
      ...(preview.summary ?? []).map((line) => `- ${oneLine(line)}`),
      ...(preview.processId
        ? [`- **Everything it saw:** ${link('open in Interviews', `/jobs/interviews?process=${encodeURIComponent(preview.processId)}${preview.noteId ? `&note=${encodeURIComponent(preview.noteId)}` : ''}`)}`]
        : []),
    ]
    : [];

  const emailLines = emails.flatMap((email) => {
    const gmail = gmailLink(email);
    const kind = email.eventKind === 'assessment-reminder' ? 'Reminder' : 'Invitation';
    const heading = [
      `**${kind}**`,
      email.subject ? `"${oneLine(email.subject)}"` : undefined,
      email.from ? `from ${oneLine(email.from)}` : undefined,
      displayTime(new Date(email.receivedAt)),
    ].filter(Boolean).join(' · ');
    return [
      `- ${heading}${gmail ? ` — ${link('open in Gmail', gmail)}` : ''}`,
      ...(email.summary ? [`  - ${oneLine(email.summary)}`] : []),
      ...(emailMessageIds(email).length > 1 ? [`  - Received ${emailMessageIds(email).length} emails; folded into one assessment.`] : []),
      ...(email.supportingParaphrase && email.supportingParaphrase !== email.summary
        ? [`  - ${oneLine(email.supportingParaphrase)}`]
        : []),
      ...notesUnderEmail(email.notes),
    ];
  });

  return endWithMarker([
    `Online assessment from **${listing.company}** for **${listing.positionTitle}**.`,
    '',
    ...facts,
    ...previewLines,
    ...(emailLines.length > 0 ? ['', '**Emails**', '', ...emailLines] : []),
    '',
  ]);
}

/** Regenerates the block above the marker; text below it (or notes with no marker) is kept. */
export function mergeNotes(generated: string, existing: string | undefined): string {
  if (!existing) return generated;
  const at = existing.indexOf(ASSESSMENT_NOTES_MARKER);
  const userNotes = at === -1 ? existing : existing.slice(at + ASSESSMENT_NOTES_MARKER.length);
  return userNotes.trim() ? `${generated}\n\n${userNotes.trim()}` : generated;
}

function openAssessmentTask(application: JobApplicationRecord, tasks: Task[]): Task | undefined {
  const taskId = application.assessmentTask?.taskId;
  return taskId ? tasks.find((task) => task.id === taskId) : undefined;
}

/**
 * Adds an online assessment to the have-to-do backlog and puts it at the top
 * of Current. An application gets one open OA task at a time: while the last
 * one is still in General (not completed or removed), it is refreshed instead.
 * Returns true when a task was created.
 */
export function ensureAssessmentTask(
  application: JobApplicationRecord,
  listing: AssessmentListing,
  now: string,
): boolean {
  ensureCurrentSystemThroughToday();
  if (openAssessmentTask(application, readGeneralTasks(LIST_TYPE).tasks)) {
    syncAssessmentTask(application, listing);
    return false;
  }
  const general = readGeneralTasks(LIST_TYPE);
  const deadline = validDate(latest(assessmentEmails(application), 'deadline'));
  const task: Task = {
    id: randomUUID(),
    text: `Complete ${listing.company} OA (${listing.positionTitle})`,
    notesMarkdown: buildAssessmentNotes(listing, application),
    ...(deadline ? { dueDate: localDate(deadline) } : {}),
  };
  general.tasks.push(task);
  writeGeneralTasks(general, LIST_TYPE);
  if (task.dueDate) handleDueDateSetup(task.dueDate, LIST_TYPE, task);
  addTaskToCurrent(LIST_TYPE, task.id, 0);
  refreshActiveDailySnapshots();
  application.assessmentTask = { taskId: task.id, createdAt: now, ...(task.dueDate ? { emailDueDate: task.dueDate } : {}) };
  application.stepTasks = [...(application.stepTasks ?? []), { taskId: task.id, kind: 'assessment', createdAt: now }];
  return true;
}

/**
 * Brings an open OA task up to date with what the emails now say: notes, and
 * a due date once a deadline is known (a due date set by hand is kept).
 * Returns true when the task changed.
 */
export function syncAssessmentTask(application: JobApplicationRecord, listing: AssessmentListing): boolean {
  const general = readGeneralTasks(LIST_TYPE);
  const task = openAssessmentTask(application, general.tasks);
  if (!task) return false;
  const notes = mergeNotes(buildAssessmentNotes(listing, application), task.notesMarkdown);
  const deadline = validDate(latest(assessmentEmails(application), 'deadline'));
  const emailDueDate = deadline ? localDate(deadline) : undefined;
  const managed = !task.dueDate || task.dueDate === application.assessmentTask?.emailDueDate ||
    (!application.assessmentTask?.emailDueDate && task.dueDate === emailDueDate &&
      !!task.notesMarkdown?.includes(ASSESSMENT_NOTES_MARKER));
  const dueDate = managed ? emailDueDate ?? task.dueDate : task.dueDate;
  if (managed && emailDueDate && application.assessmentTask) application.assessmentTask.emailDueDate = emailDueDate;
  if (notes === task.notesMarkdown && dueDate === task.dueDate) return false;
  const previous = { ...task };
  task.notesMarkdown = notes;
  if (dueDate) task.dueDate = dueDate;
  writeGeneralTasks(general, LIST_TYPE);
  if (task.dueDate && task.dueDate !== previous.dueDate) handleDueDateSetup(task.dueDate, LIST_TYPE, task, previous);
  refreshActiveDailySnapshots();
  return true;
}

/** One OA task for matching invitations across roles at the same employer. Each role keeps its stage. */
export function foldSharedAssessmentTasks(
  applications: Record<string, JobApplicationRecord>, listings: JobListing[], now: string,
): number {
  const groups: Array<{ application: JobApplicationRecord; listing: JobListing; invitation: JobEmployerUpdate }[]> = [];
  for (const application of Object.values(applications)) {
    const listing = listings.find(item => item.id === application.listingId);
    const invitation = assessmentEmails(application)[0];
    if (!listing || !invitation || application.employerStage !== 'assessment') continue;
    const group = groups.find(items => items.some(item =>
      item.listing.company.toLowerCase().trim() === listing.company.toLowerCase().trim() &&
      sameEmployerEmail(item.invitation, invitation, true)));
    if (group) group.push({ application, listing, invitation });
    else groups.push([{ application, listing, invitation }]);
  }
  let removed = 0;
  for (const group of groups.filter(items => items.length > 1)) {
    const general = readGeneralTasks(LIST_TYPE);
    const open = group.flatMap(item => {
      const task = openAssessmentTask(item.application, general.tasks);
      return task ? [{ ...item, task }] : [];
    });
    if (!open.length) continue;
    const retained = open[0];
    const ids = [...new Set(group.flatMap(item => emailMessageIds(item.invitation)))];
    for (const item of group) foldEmployerEmail(retained.invitation, item.invitation);
    for (const item of group) {
      item.invitation.emailMessageIds = ids;
      item.application.assessmentTask = { ...retained.application.assessmentTask! };
    }
    const roleNotes = group.map(item => `- ${item.listing.positionTitle}: ${link('open application', `/jobs?application=${encodeURIComponent(item.listing.id)}`)}`).join('\n');
    const generated = buildAssessmentNotes(retained.listing, retained.application)
      .replace(`\n${ASSESSMENT_NOTES_MARKER}`, `\n${SHARED_ASSESSMENT_HEADING}\n\n${roleNotes}\n\n${ASSESSMENT_NOTES_MARKER}`);
    let notes = mergeNotes(generated, retained.task.notesMarkdown);
    const duplicateTasks = [...new Map(open.filter(item => item.task.id !== retained.task.id).map(item => [item.task.id, item.task])).values()];
    for (const task of duplicateTasks) {
      const markerAt = task.notesMarkdown?.indexOf(ASSESSMENT_NOTES_MARKER) ?? -1;
      const userNotes = markerAt >= 0 ? task.notesMarkdown!.slice(markerAt + ASSESSMENT_NOTES_MARKER.length).trim() : task.notesMarkdown?.trim();
      if (userNotes && !notes.includes(userNotes)) notes += `\n\n${userNotes}`;
    }
    retained.task.notesMarkdown = notes;
    if (!retained.task.dueDate) {
      const dates = open.flatMap(item => item.task.dueDate ? [item.task.dueDate] : []).sort();
      if (dates[0]) retained.task.dueDate = dates[0];
    }
    const removedIds = new Set(duplicateTasks.map(task => task.id));
    if (removedIds.size) {
      removeTaskIdsFromCurrent(LIST_TYPE, [...removedIds]);
      removeTaskIdsFromTodayOverrides([...removedIds], LIST_TYPE);
    }
    general.tasks = general.tasks.filter(task => !removedIds.has(task.id));
    writeGeneralTasks(general, LIST_TYPE);
    refreshActiveDailySnapshots();
    removed += removedIds.size;
    for (const item of group) item.application.updatedAt = now;
  }
  return removed;
}
