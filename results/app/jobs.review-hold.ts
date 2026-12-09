import { expect, type AppCheck } from '../kit/checks';
import { answers, application, claim, draftedApplication, drafts, posting, question, queuedPosting, report, submits } from '../worlds/jobs';

type Review = { listingId: string; questionId: string; status: string };
const PHONE = question('phone', 'Phone number');

export default {
  result: 'jobs.review-hold',
  ways: {
    async 'the worker drafts an ordinary and an eligibility answer'(d) {
      const { jobId } = await draftedApplication(d);
      const { status } = await application(d, jobId);
      const waiting = ((await d.get('/api/jobs/applications/list')).reviewItems as Review[])
        .filter((r) => r.listingId === jobId && r.status === 'pending');
      expect(status === 'awaiting-user-input' && waiting.length === 2, 'The drafted answers do not wait for your review.');
      expect(!(await claim(d)), 'The worker can take the application back to submit before you reviewed its drafted answers.');
      await d.daysPass(2);
      expect(!(await claim(d)), 'Once the review deadline passed, the worker can submit an eligibility answer you never reviewed.');
    },
    async 'one answer he saved before and one drafted'(d) {
      const { jobId } = await queuedPosting(d);
      await report(d, (await claim(d))!, 'record-questions', { questions: [PHONE] });
      await answers(d, jobId, [{ questionId: 'phone', answer: '732-555-0142' }]);
      await submits(d, (await claim(d))!);
      const { listing } = await d.post('/api/jobs/add', posting('Copperline Systems', 'Software Engineer, New Grad'));
      const run = (await claim(d))!;
      const why = 'Why do you want to work at Copperline Systems?';
      await report(d, run, 'record-questions', { retainLease: true, questions: [PHONE, question('why', why)] });
      await drafts(d, run, { why }, { why: 'I like their tools.' }, 'Copperline Systems');
      const { applications, reviewItems } = await d.get('/api/jobs/applications/list');
      const asked = (applications[listing.id].questions as { id: string; resolution: string }[]).filter((q) => q.resolution === 'pending');
      const held = (reviewItems as Review[]).filter((r) => r.listingId === listing.id && r.status === 'pending').map((r) => r.questionId);
      const waiting = [...asked.map((q) => q.id), ...held].join(' and ');
      expect(waiting === 'why', `Waiting for you: ${waiting || 'nothing'}; only the drafted answer should wait, not the one that matches your saved answer.`);
    },
  },
} satisfies AppCheck;
