import { expect, type AppCheck } from '../kit/checks';
import { claim, posting, submits } from '../worlds/jobs';

export default {
  result: 'jobs.apply-scope',
  ways: {
    async 'a summer internship, an archived posting and a saved one'(d) {
      await d.post('/api/jobs/add', { ...posting('Copperline Systems', 'Software Engineer Intern, Summer 2027'), applicationCategories: ['summer-internship'] });
      await d.post('/api/jobs/add', posting('Driftwood Labs', 'Software Engineer, New Grad', 'archived'));
      const { listing } = await d.post('/api/jobs/add', posting('Bluefin Analytics', 'Software Engineer, New Grad'));
      expect(await claim(d).then((run) => !run, () => true), 'The worker was given an application while you had it switched off.');
      await d.post('/api/jobs/applications/control', { action: 'start' });
      const run = await claim(d);
      expect(run?.jobId === listing.id, 'The worker was not given the posting you saved.');
      await submits(d, run!);
      expect(!(await claim(d)), 'The worker was given a posting you archived or one in a category you switched off.');
    },
  },
} satisfies AppCheck;
