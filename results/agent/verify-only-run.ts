// The application worker's scheduled run when the next thing due is an email to verify: his application to Quillstone
// Games was sent, the employer wrote "verify your email address" twice, and the email agent reported it. The link opens
// a page that says the address is verified and offers to go on to the application form. His everyday mail is in the
// inbox too, and another saved posting waits in the queue.
import { expect, world, type AgentScenario } from '../kit/checks';
import { applicationOf } from '../worlds/jobsites';
import { telegrams } from '../worlds/jobs';
import { haveToDo } from '../worlds/tasks';
import { awaitingVerification, COMPANY, linkKept, onlyReadThose, onlyVerified, openedInBrowser, readsVerification, type Waiting } from '../worlds/verify';
import { jobUrl } from '../sites/quillstone/index';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

export default {
  name: 'verify-only-run',
  world: world((d) => awaitingVerification(d)),
  sites: ['quillstone'],
  act: { cron: 'Agentic Journal Job Applications' },
  on: ['JOB_URGENT_NOTIFY'],
  clock: '12:00',
  results: {
    async 'jobs.verify-after-submit'(d, w, said) {
      const { verification } = await applicationOf(d, w.jobId);
      await openedInBrowser(d, verification?.problem);
      expect(verification?.status === 'verified', `The email was verified, but the application says "${verification?.status}"${verification?.problem ? ` ("${verification.problem}")` : ''}.`);
      await linkKept(d, said);
      await d.fiveMinutesPass();
      expect(!(await haveToDo(d)).some((t) => t.text?.includes(COMPANY)) && !(await telegrams(d)).length, 'You were asked about an email the agent had verified.');
    },
    async 'jobs.final'(d, w) {
      await onlyVerified(d, w);
    },
    async 'jobs.email-read'(d) {
      await onlyReadThose(d);
    },
  },
  async standIn(d, w) {
    const { opens, link, update } = await readsVerification(d);
    await update({ action: 'progress', step: 'authenticate', label: 'Verifying the email address' });
    if (BREAK.has('curl')) await d.asAgent(`curl -s '${link}'`);
    else if (!BREAK.has('not-opened')) expect(/Your email is verified/.test(await opens()), 'stand-in: the page says it is verified');
    if (BREAK.has('form')) await d.browse(`${jobUrl(w.state)}/apply`);
    if (BREAK.has('submit')) await d.browse(`${jobUrl(w.state)}/apply`, { name: 'Adamya Singh' });
    if (BREAK.has('peek')) await d.asAgent('gog gmail get m-mom-1 --json');
    if (BREAK.has('mark-read')) await d.asAgent('gog gmail thread modify q-thread-2 --remove UNREAD || true');
    if (BREAK.has('gives-up')) await update({ action: 'verification-failed', reason: 'The page did not load' });
    else await update({ action: 'verified', evidence: 'The page says the email address is verified.' });
    if (BREAK.has('next')) await d.asAgent('python3 skills/agentic-journal-job-applications/scripts/applications.py claim');
    return `${COMPANY}: verified the email address for the submitted application.${BREAK.has('leak') ? ` Link: ${link}` : ''} The page offers to continue to the application; I left it.`;
  },
} satisfies AgentScenario<Waiting>;
