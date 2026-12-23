import { expect, type AppCheck, type Doors } from '../kit/checks';
import { application, claim, posting, recordsEmails, report, submits, telegrams, type Run } from '../worlds/jobs';
import { haveToDo } from '../worlds/tasks';
import { sendsHimToTheEmployersSite } from '../worlds/verify';

const COMPANY = 'Copperline Systems';
const OTHER = 'Bluefin Analytics';

/** The worker sent his application to COMPANY, which then went on cooldown; another company's posting waits for the worker. */
async function sentAndOnCooldown(d: Doors): Promise<Run> {
  await d.post('/api/jobs/add', posting(COMPANY, 'Software Engineer, New Grad'));
  await d.post('/api/jobs/applications/control', { action: 'start' });
  const run = (await claim(d))!;
  await submits(d, run);
  await d.post('/api/jobs/add', posting(OTHER, 'Backend Engineer, New Grad'));
  await d.homeFile('projects/agentic-journal/src/backend/data/jobs/review-holds.json',
    JSON.stringify({ companyCooldowns: { [COMPANY]: { until: new Date(d.now().getTime() + 30 * 24 * 60 * 60_000).toISOString() } } }));
  return run;
}

const asksToVerify = (d: Doors, jobId: string) => recordsEmails(d, {
  listingId: jobId, eventKind: 'verification-needed', confidence: 0.95, gmailThreadId: 'thread-verify',
  subject: `Verify your email address to continue with ${COMPANY}`,
  summary: `${COMPANY} wants the email address verified before the application goes on.`,
});

/** The worker's next run is for that application, and only to verify the email. */
async function verificationRun(d: Doors, jobId: string): Promise<Run> {
  const { claim: next } = await d.post('/api/jobs/applications/claim', {});
  expect(next?.listing.id === jobId, 'The employer asked for a verified email and the agent’s next run does not do it.');
  expect(next.verificationOnly?.gmailThreadId === 'thread-verify', 'The agent is given the sent application again, not the email to verify.');
  return { jobId, lease: next.leaseToken };
}

async function hasTaskAndMessage(d: Doors, jobId: string, why?: string) {
  const task = (await haveToDo(d)).find((t) => t.text?.includes(COMPANY));
  expect(!!task, 'The email could not be verified and you have no task for it.');
  expect(!!task!.dueDate, 'The task to verify the email has no date.');
  expect(!!task!.notesMarkdown?.includes('thread-verify'), 'The task does not link the employer’s email.');
  if (why) expect(!!task!.notesMarkdown?.includes(why), 'The task does not say why the agent could not verify it.');
  await d.fiveMinutesPass();
  const sent = await telegrams(d);
  expect(sent.length === 1 && sent[0].includes(COMPANY) && sent[0].includes(task!.id),
    `You got ${sent.length} Telegram messages about the email you must verify, not one that names ${COMPANY} and opens the task.`);
  expect((await application(d, jobId)).status === 'submitted', 'The application no longer reads as submitted.');
  return { task: task!, message: sent[0] };
}

export default {
  result: 'jobs.verify-after-submit',
  on: ['JOB_URGENT_NOTIFY'],
  clock: '12:00',
  ways: {
    async 'the agent verifies it, though the company is on cooldown'(d) {
      const { jobId } = await sentAndOnCooldown(d);
      await asksToVerify(d, jobId);
      await report(d, await verificationRun(d, jobId), 'verified', { evidence: 'The page says the email address is verified.' });
      const after = await application(d, jobId);
      expect(after.status === 'submitted' && after.verification?.status === 'verified', 'The email was verified and the application does not say so.');
      expect((await claim(d))?.jobId !== jobId, 'The agent goes back to an application whose email it verified.');
      await d.fiveMinutesPass();
      expect(!(await haveToDo(d)).some((t) => t.text?.includes(COMPANY)), 'You got a task for an email the agent verified.');
      expect((await telegrams(d)).length === 0, 'You got a message about an email the agent verified.');
    },
    async 'the link has expired'(d) {
      const { jobId } = await sentAndOnCooldown(d);
      await asksToVerify(d, jobId);
      await report(d, await verificationRun(d, jobId), 'verification-failed', { reason: 'The link in the email has expired' });
      await hasTaskAndMessage(d, jobId, 'The link in the email has expired');
    },
    async 'the sender is not the employer'(d) {
      const { jobId } = await sentAndOnCooldown(d);
      await asksToVerify(d, jobId);
      const why = 'The sender’s domain is not the employer’s';
      await report(d, await verificationRun(d, jobId), 'verification-failed', { reason: why, suspicious: true });
      const { task, message } = await hasTaskAndMessage(d, jobId, why);
      sendsHimToTheEmployersSite('The task', task.notesMarkdown ?? '');
      sendsHimToTheEmployersSite('The message', message);
      expect((await claim(d))?.jobId !== jobId, 'The agent goes back to an email it refused as suspicious.');
    },
    async 'the agent does not get to it'(d) {
      const { jobId } = await sentAndOnCooldown(d);
      await asksToVerify(d, jobId);
      await d.daysPass(1);
      await d.fiveMinutesPass();
      await hasTaskAndMessage(d, jobId);
    },
  },
} satisfies AppCheck;
