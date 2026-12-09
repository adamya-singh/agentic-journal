import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claim, draftedApplication, submits } from '../worlds/jobs';

/** Whether his saved answers hold one for the question that starts with `start`. */
const saved = async (d: Doors, start: string) =>
  ((await d.get('/api/jobs/applications/list')).answerBank as { prompt: string }[]).some((e) => e.prompt.startsWith(start));

export default {
  result: 'jobs.bank-reviewed',
  ways: {
    async 'one draft confirmed, one sent unreviewed at the deadline'(d) {
      const { degree } = await draftedApplication(d);
      expect(!(await saved(d, 'Will you')) && !(await saved(d, 'Why')), 'A drafted answer was saved for reuse before you reviewed it.');
      await d.post('/api/jobs/applications/reviews', { reviewId: degree, action: 'confirm' });
      expect(await saved(d, 'Will you'), 'An answer you confirmed was not saved for reuse.');
      await d.daysPass(2);
      await submits(d, (await claim(d))!);
      expect(!(await saved(d, 'Why')), 'A drafted answer you never reviewed was saved for reuse once the application went in.');
    },
  },
} satisfies AppCheck;
