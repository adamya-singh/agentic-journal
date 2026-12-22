// Worlds for the Jobs results, built through doors only, and the application worker's reports, sent through the door
// its skill's CLI (applications.py) sends them to.
import { world, type Doors } from '../kit/checks';

/** A made-up posting's fields, as the postings box adds them. */
export const posting = (company: string, positionTitle: string, status = 'saved') => ({
  company,
  companySummary: `${company} builds software.`,
  positionTitle,
  location: 'New York, NY',
  applicationCategories: ['new-grad'],
  status,
  salary: '$150,000',
  link: `https://jobs.example.com/${company.toLowerCase().replace(/\W+/g, '-')}/1`,
  source: { name: 'Results suite', link: 'https://jobs.example.com' },
  notes: 'Pros: good team. Cons: none yet.',
});

/** One posting as the applications view shows it. */
export const application = async (d: Doors, jobId: string) => (await d.get('/api/jobs/applications/list')).applications[jobId];

/** A posting he saved to apply to, and the application worker started. */
export const queuedPosting = world(async (d) => {
  const { listing } = await d.post('/api/jobs/add', posting('Bluefin Analytics', 'Software Engineer, New Grad'));
  await d.post('/api/jobs/applications/control', { action: 'start' });
  return { jobId: listing.id as string };
});

export interface Run { jobId: string; lease: string }

/** The worker claims the next application (`applications.py claim`); null when there is none. */
export async function claim(d: Doors): Promise<Run | null> {
  const { claim } = await d.post('/api/jobs/applications/claim', {});
  return claim && { jobId: claim.listing.id, lease: claim.leaseToken };
}

/** One worker report on its claimed application (`applications.py update`). */
export const report = (d: Doors, run: Run, action: string, more: object = {}) =>
  d.post('/api/jobs/applications/update', { listingId: run.jobId, leaseToken: run.lease, action, ...more });

/** A 1200x900 PNG header: what the screenshot upload reads. */
export const PNG = Buffer.alloc(45);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(PNG);
PNG.writeUInt32BE(13, 8);
PNG.write('IHDR', 12);
PNG.writeUInt32BE(1200, 16);
PNG.writeUInt32BE(900, 20);
PNG.write('IEND', 37);

/** The worker captures the filled form (`start-capture`, `upload-screenshot`, `complete-capture`). */
export async function captures(d: Doors, run: Run) {
  const captureId = (await report(d, run, 'start-screenshot-capture')).application.incompleteScreenshotCapture.id;
  const form = new FormData();
  const fields = { listingId: run.jobId, leaseToken: run.lease, captureId, pageNumber: '1', segmentNumber: '1', label: 'Page 1' };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set('image', new Blob([PNG], { type: 'image/png' }), 'page-1.png');
  await d.post('/api/jobs/applications/screenshots', form);
  await report(d, run, 'complete-screenshot-capture', { captureId });
}

/** The worker captures the filled form and clicks Submit. */
export async function clicksSubmit(d: Doors, run: Run) {
  await captures(d, run);
  return report(d, run, 'submission-attempted');
}

/** The worker submits and sees the employer's confirmation. */
export async function submits(d: Doors, run: Run) {
  await clicksSubmit(d, run);
  return report(d, run, 'submitted', { message: 'Thank you for applying to Bluefin Analytics.' });
}

/** A question as the worker records it from the form. */
export const question = (id: string, prompt: string, options?: string[]) => ({
  id, prompt, required: true, kind: options ? 'single-select' : 'text', resolution: 'pending',
  ...(options ? { options: options.map((o) => ({ value: o, label: o })) } : {}),
});

/** The worker drafts `drafted` ({ questionId: answer }) for its claimed application at `company` (`record-auto-answers`). */
export async function drafts(d: Doors, run: Run, prompts: Record<string, string>, drafted: Partial<Record<string, string>>, company = 'Bluefin Analytics') {
  return report(d, run, 'record-auto-answers', {
    answers: Object.entries(drafted).map(([questionId, answer]) => ({
      questionId, answer, confidence: 0.8, assumptions: [],
      docAppend: {
        status: 'saved', attemptedAt: new Date().toISOString(),
        entry: `openclaw - ${prompts[questionId]} (${company} — Software Engineer, New Grad) ${answer}`,
      },
    })),
  });
}

/**
 * A queued posting the worker has drafted two answers for, an ordinary one and an eligibility one, now held for his
 * review: `why` ("Why Bluefin?") and `degree` (a Yes/No on his degree).
 */
export const draftedApplication = world(async (d) => {
  const { jobId } = await queuedPosting(d);
  const run = (await claim(d))!;
  const prompts = { why: 'Why do you want to work at Bluefin Analytics?', degree: 'Will you have completed your bachelor degree by June 2027?' };
  await report(d, run, 'record-questions', {
    retainLease: true, questions: [question('why', prompts.why), question('degree', prompts.degree, ['Yes', 'No'])],
  });
  await drafts(d, run, prompts, { why: 'I like data tools.', degree: 'Yes' });
  const reviews = (await d.get('/api/jobs/applications/list')).reviewItems as { id: string; questionId: string }[];
  const review = (questionId: string) => reviews.find((r) => r.questionId === questionId)!.id;
  return { jobId, why: review('why'), degree: review('degree') };
});

/** A posting he applied to by hand. */
export const appliedJob = async (d: Doors, company: string, positionTitle = 'Software Engineer, New Grad') =>
  (await d.post('/api/jobs/add', posting(company, positionTitle, 'applied'))).listing.id as string;

/** The email agent's report of employer emails (`email_updates.py record`), each about `listingId`, an hour ago. */
export const employerEmails = (d: Doors, ...emails: object[]) => d.post('/api/jobs/applications/email-updates', {
  action: 'record',
  emails: emails.map((email) => ({
    gmailMessageId: `m-${Math.random().toString(36).slice(2)}`, receivedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    from: 'recruiting@employer.example', subject: 'About your application', summary: 'The employer wrote about the application.',
    relevant: true, confidence: 1, ...email,
  })),
});

/** The same report made with the email agent's own CLI (`email_updates.py record --file`), each email just come in. */
export async function recordsEmails(d: Doors, ...emails: object[]) {
  const file = await d.agentFile(`email-updates-${Math.random().toString(36).slice(2)}.json`, JSON.stringify({
    emails: emails.map((email) => {
      const id = Math.random().toString(36).slice(2);
      return {
        gmailMessageId: `m-${id}`, gmailThreadId: `t-${id}`, receivedAt: new Date(Date.now()).toISOString(),
        from: 'no-reply@employer.example', subject: 'About your application', summary: 'The employer wrote about the application.',
        relevant: true, ...email,
      };
    }),
  }));
  return d.cliOnce('agentic-journal-job-email-updates', 'email_updates.py', 'record', '--file', file);
}

/** What the Journal's Telegram bot sent him so far. */
export const telegrams = async (d: Doors) => (await d.sent()).filter((s) => s.via === 'telegram').map((s) => s.args[1]);

/** He answers questions on one application, as the application window sends them. */
export const answers = (d: Doors, listingId: string, responses: object[]) =>
  d.post('/api/jobs/applications/answers', { listingId, responses });

/** One posting as the box lists it. */
export const listing = async (d: Doors, jobId: string) =>
  ((await d.get('/api/jobs/list')).listings as { id: string; status: string; track?: string; company: string }[])
    .find((l) => l.id === jobId);

/** A made-up one-page PDF: what a transcript upload reads. */
export const PDF = Buffer.from('%PDF-1.4\n% A made-up unofficial transcript for test Journals.\n%%EOF\n');

/** The postings search adds `p` with the postings CLI (`jobs.py add`); later flags override earlier ones. */
export const searchAdds = (d: Doors, p: ReturnType<typeof posting>, ...more: string[]) =>
  d.cli('agentic-journal-job-postings', 'jobs.py', 'add', '--company', p.company, '--company-summary', p.companySummary,
    '--position-title', p.positionTitle, '--location', p.location, '--application-category', 'new-grad',
    '--salary', p.salary, '--link', p.link, '--notes', p.notes, ...more);

/** One posting's OA task id, or undefined. */
export const oaTaskId = async (d: Doors, jobId: string): Promise<string | undefined> =>
  (await application(d, jobId))?.assessmentTask?.taskId;

/** A job he applied to, whose employer has just emailed an online assessment: the Journal made its OA task. */
export const appliedJobWithOa = world(async (d) => {
  const jobId = await appliedJob(d, 'Northwind Robotics');
  await employerEmails(d, { listingId: jobId, stage: 'assessment', subject: 'Your Northwind online assessment' });
  const taskId = await oaTaskId(d, jobId);
  if (!taskId) throw new Error('GET /api/jobs/applications/list: the job has no OA task');
  return { jobId, taskId };
});

/** A New York day (YYYY-MM-DD) and time (HH:MM) as an ISO time with its offset: how employers and OpenClaw state one. */
export function newYork(day: string, time: string): string {
  const noonUtc = new Date(`${day}T12:00:00Z`);
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
    .formatToParts(noonUtc).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT-05:00';
  return `${day}T${time}:00${zone.replace('GMT', '') || '+00:00'}`;
}

/** A step of a job's thread, as the job's window lists it. */
export type ThreadStep = { taskId: string; text: string; kind: string; open: boolean; dueDate?: string; dueTime?: string; completedAt?: string };

/** A job's thread as its window shows it (GET /api/jobs/thread). */
export const threadOf = async (d: Doors, jobId: string) => (await d.get(`/api/jobs/thread?id=job-${jobId}`)).data as {
  steps: ThreadStep[];
  rounds: { id: string; name: string; at?: string; state: string; stepTaskId?: string }[];
  waiting?: { on: string };
};

export const BOOKING_COMPANY = 'Lakeview Systems';
export const BOOKING_ROLE = 'Software Engineer, New Grad';

/**
 * A job he applied to whose employer invited him to a pre-screen `invitedDaysAgo` days ago (at 10 AM New York), so the
 * Journal made the job's thread and its booking step, "Schedule Lakeview Systems pre-screen (…)", due the day after
 * the invite: with the default, that day has passed and the step reads overdue.
 */
export const bookingStep = (invitedDaysAgo = 3) => world(async (d) => {
  const jobId = await appliedJob(d, BOOKING_COMPANY, BOOKING_ROLE);
  await employerEmails(d, {
    listingId: jobId, stage: 'interview', interviewRound: 'Pre-screen', from: 'Lakeview Systems Recruiting <recruiting@lakeview-systems.example>',
    subject: 'Lakeview Systems: pick a time for your pre-screen', summary: 'Lakeview Systems invites him to a 30-minute pre-screen and asks him to book a slot.',
    receivedAt: newYork(d.today(-invitedDaysAgo), '10:00'),
  });
  const step = (await threadOf(d, jobId)).steps.find((s) => s.open && /^Schedule /.test(s.text));
  if (!step) throw new Error('GET /api/jobs/thread: the pre-screen invite made no "Schedule…" step');
  return { jobId, job: `job-${jobId}`, stepId: step.taskId, stepText: step.text, stepDue: step.dueDate };
});
