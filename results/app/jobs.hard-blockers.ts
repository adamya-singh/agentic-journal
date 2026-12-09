import { expect, type AppCheck } from '../kit/checks';
import { application, claim, posting, report } from '../worlds/jobs';

type Question = { prompt: string; resolution: string };

/** One blocker per application, as the worker words them. */
const BLOCKERS: [string, string][] = [
  ['Bluefin Analytics', 'Verify your identity with ID.me before the application can continue.'],
  ['Copperline Systems', 'Approve the Workday sign-in with the passkey on your phone.'],
  ['Driftwood Labs', 'Solve the CAPTCHA on the Submit page; two tries in the browser did not pass it.'],
  ['Ember Health', 'The employer requires an official transcript from your registrar, which you have not given me.'],
];

export default {
  result: 'jobs.hard-blockers',
  ways: {
    async 'an identity check, a passkey, a CAPTCHA and a missing official file'(d) {
      await d.post('/api/jobs/applications/control', { action: 'start' });
      for (const [company, prompt] of BLOCKERS) {
        const { listing } = await d.post('/api/jobs/add', posting(company, 'Software Engineer, New Grad'));
        const taken = await report(d, (await claim(d))!, 'awaiting-action', { prompt }).then(() => true, () => false);
        const { status, questions } = await application(d, listing.id);
        expect(taken && status === 'awaiting-user-input' && (questions as Question[]).some((q) => q.prompt === prompt && q.resolution === 'pending'),
          `“${prompt}” did not stop the ${company} application and come to you.`);
      }
    },
  },
} satisfies AppCheck;
