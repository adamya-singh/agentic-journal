import { expect, type AppCheck } from '../kit/checks';
import { posting, searchAdds } from '../worlds/jobs';

const BLUEFIN = posting('Bluefin Analytics', 'Machine Learning Engineer, New Grad');

export default {
  result: 'jobs.promote',
  ways: {
    async 'the postings search finds a role the wide net already has'(d) {
      const { listing } = await d.post('/api/jobs/add', { ...BLUEFIN, track: 'wide', notes: 'Found on Jobright.' });
      const addedAgain = await searchAdds(d, BLUEFIN, '--link', 'https://boards.example.com/bluefin/ml').then(() => true, () => false);
      await d.cli('agentic-journal-job-postings', 'jobs.py', 'update', '--id', listing.id, '--track', 'focus', '--notes', BLUEFIN.notes);
      const box = ((await d.get('/api/jobs/list')).listings as { company: string; track: string }[]).filter((l) => l.company === BLUEFIN.company);
      expect(!addedAgain && box.length === 1, `A role already in the wide net was added to North Star again: the box has it ${box.length} times.`);
      expect(box[0].track === 'focus', 'The wide-net role was not moved into your North Star search.');
    },
  },
} satisfies AppCheck;
