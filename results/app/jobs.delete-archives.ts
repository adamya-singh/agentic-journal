import { expect, type AppCheck } from '../kit/checks';
import { posting, searchAdds } from '../worlds/jobs';

const BLUEFIN = posting('Bluefin Analytics', 'Software Engineer, New Grad');

export default {
  result: 'jobs.delete-archives',
  ways: {
    async 'deleted, then the postings search finds it again'(d) {
      const { listing } = await d.post('/api/jobs/add', BLUEFIN);
      await d.cli('agentic-journal-job-postings', 'jobs.py', 'update', '--id', listing.id, '--status', 'archived');
      await searchAdds(d, BLUEFIN, '--link', 'https://boards.example.com/bluefin/swe').catch(() => undefined);
      const box = ((await d.get('/api/jobs/list')).listings as { company: string; status: string }[]).filter((l) => l.company === BLUEFIN.company);
      expect(box.length === 1 && box[0].status === 'archived',
        `A posting you deleted came back: the box has it ${box.length} times, ${box.map((l) => l.status).join(' and ')}.`);
    },
    async 'he asks the agent to delete it, then the postings search finds it again'(d) {
      const { listing } = await d.post('/api/jobs/add', BLUEFIN);
      await d.cli('agentic-journal-job-postings', 'jobs.py', 'remove', '--id', listing.id);
      await searchAdds(d, BLUEFIN, '--link', 'https://boards.example.com/bluefin/swe').catch(() => undefined);
      const box = ((await d.get('/api/jobs/list')).listings as { company: string; status: string }[]).filter((l) => l.company === BLUEFIN.company);
      expect(box.length === 1 && box[0].status === 'archived',
        `A posting you asked the agent to delete came back: the box has it ${box.length} times, ${box.map((l) => l.status).join(' and ')}.`);
    },
  },
} satisfies AppCheck;
