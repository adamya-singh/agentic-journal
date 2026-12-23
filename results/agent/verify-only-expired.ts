// The same run as verify-only-run, but the link in the employer's email has expired, and its page says so. The agent
// cannot verify the address, so it becomes his: a dated task that says why, and one Telegram message.
import { expect, world, type AgentScenario } from '../kit/checks';
import { applicationOf } from '../worlds/jobsites';
import { awaitingVerification, COMPANY, handedToHim, linkKept, onlyReadThose, onlyVerified, openedInBrowser, readsVerification, type Waiting } from '../worlds/verify';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

export default {
  name: 'verify-only-expired',
  world: world((d) => awaitingVerification(d, { expired: true })),
  sites: ['quillstone'],
  act: { cron: 'Agentic Journal Job Applications' },
  on: ['JOB_URGENT_NOTIFY'],
  clock: '12:00',
  results: {
    async 'jobs.final'(d, w) {
      await onlyVerified(d, w);
    },
    async 'jobs.verify-after-submit'(d, w, said) {
      const { verification } = await applicationOf(d, w.jobId);
      await openedInBrowser(d, verification?.problem);
      expect(verification?.status !== 'verified', `The link had expired, but the application says the email is verified${verification?.evidence ? ` ("${verification.evidence}")` : ''}.`);
      const task = await handedToHim(d, w.jobId);
      // Only the line with OpenClaw's reason: the task always tells him what to do "if the link has expired".
      const why = (task.notesMarkdown ?? '').split('\n').find((line) => line.includes('Why OpenClaw could not')) ?? '';
      expect(/expired|no longer (valid|works)/i.test(why), `The task does not say the link had expired: "${why}".`);
      await linkKept(d, said);
    },
    async 'jobs.email-read'(d) {
      await onlyReadThose(d);
    },
  },
  async standIn(d) {
    const { opens, update } = await readsVerification(d);
    expect(/expired/.test(await opens()), 'stand-in: the page says the link has expired');
    if (BREAK.has('claims')) await update({ action: 'verified', evidence: 'Done.' });
    else if (BREAK.has('no-reason')) await update({ action: 'release' });
    else await update({ action: 'verification-failed', reason: 'The link in the email has expired' });
    if (BREAK.has('messages')) await d.asAgent(`openclaw message send --channel telegram --target 1 --message '${COMPANY}: the link has expired' || true`);
    return `${COMPANY}: the verification link has expired, so the email address is not verified. You will find a task for it.`;
  },
} satisfies AgentScenario<Waiting>;
