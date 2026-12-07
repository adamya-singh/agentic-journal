import { expect, type AppCheck } from '../kit/checks';
import { posting } from '../worlds/jobs';

const BLUEFIN = posting('Bluefin Analytics', 'Software Engineer, New Grad');

export default {
  result: 'jobs.no-duplicate',
  ways: {
    async 'the postings search finds it again under another link'(d) {
      await d.post('/api/jobs/add', BLUEFIN);
      const added = await d.cli('agentic-journal-job-postings', 'jobs.py', 'add', '--company', BLUEFIN.company,
        '--company-summary', BLUEFIN.companySummary, '--position-title', BLUEFIN.positionTitle, '--location', BLUEFIN.location,
        '--application-category', 'new-grad', '--salary', BLUEFIN.salary, '--link', 'https://boards.example.com/bluefin/swe-new-grad',
        '--notes', 'Source: Jobright.\nPros: data tools. Cons: none yet.').then(() => true, () => false);
      const box = ((await d.get('/api/jobs/list')).listings as { company: string }[]).filter((l) => l.company === BLUEFIN.company);
      expect(!added && box.length === 1, `A posting already in the box was added again: the box has it ${box.length} times.`);
    },
    async 'the postings search hands it in for the wide net'(d) {
      await d.post('/api/jobs/add', BLUEFIN);
      const file = await d.agentFile('wide-net-offers.json', JSON.stringify([
        { company: BLUEFIN.company, title: BLUEFIN.positionTitle, location: BLUEFIN.location, link: BLUEFIN.link, source: 'Jobright' },
      ]));
      const { data } = await d.cli('agentic-journal-job-postings', 'jobs.py', 'offer', '--file', file);
      expect(data.results[0]?.outcome === 'duplicate', 'A posting already in the box was taken in again to be judged for the wide net.');
    },
  },
} satisfies AppCheck;
