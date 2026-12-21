import { expect, type AppCheck, type Doors } from '../kit/checks';
import { claim, posting, submits } from '../worlds/jobs';

const COOLDOWN = 'Copperline Systems';
const OTHER = 'Bluefin Analytics';

/**
 * He puts a company on cooldown for a day the way he does: by writing it into review-holds.json in the Journal's jobs
 * data folder (no page or CLI writes that file).
 */
const coolsDown = (d: Doors, company: string) => d.homeFile('projects/agentic-journal/src/backend/data/jobs/review-holds.json',
  JSON.stringify({ companyCooldowns: { [company]: { until: new Date(d.now().getTime() + 24 * 60 * 60_000).toISOString(), reason: 'Applied to too many of their roles' } } }));

/** The postings search hands in one posting per company for the wide net (`jobs.py offer`); each one's outcome. */
async function handsIn(d: Doors, tag: string, ...companies: string[]): Promise<Record<string, string>> {
  const file = await d.agentFile(`wide-net-offers-${tag}.json`, JSON.stringify(companies.map((company) => ({
    company, title: `Backend Engineer, New Grad (${tag})`, location: 'New York, NY',
    link: `https://boards.example.com/${company.toLowerCase().replace(/\W+/g, '-')}/backend-${tag}`, source: 'Jobright',
  }))));
  const { data } = await d.cli('agentic-journal-job-postings', 'jobs.py', 'offer', '--file', file);
  return Object.fromEntries((data.results as { company: string; outcome: string }[]).map((r) => [r.company, r.outcome]));
}

export default {
  result: 'jobs.company-cooldown',
  ways: {
    async 'the worker while a company is on cooldown, and after'(d) {
      const { listing: cooled } = await d.post('/api/jobs/add', posting(COOLDOWN, 'Software Engineer, New Grad'));
      const { listing: other } = await d.post('/api/jobs/add', posting(OTHER, 'Software Engineer, New Grad'));
      await coolsDown(d, COOLDOWN);
      await d.post('/api/jobs/applications/control', { action: 'start' });
      // The worker takes one application at a time: the first it is given, then the next once that one is sent.
      const first = await claim(d);
      expect(first?.jobId !== cooled.id, `The worker started an application to ${COOLDOWN} while it is on cooldown.`);
      expect(first?.jobId === other.id, `The worker did not start ${OTHER}'s application while only ${COOLDOWN} is on cooldown.`);
      await submits(d, first!);
      const next = await claim(d);
      expect(next?.jobId !== cooled.id, `The worker started an application to ${COOLDOWN} while it is on cooldown.`);
      await d.daysPass(2);
      const after = await claim(d);
      expect(after?.jobId === cooled.id, `The cooldown on ${COOLDOWN} ended and the worker still does not start its application.`);
    },
    async 'the wide net while a company is on cooldown, and after'(d) {
      await coolsDown(d, COOLDOWN);
      const during = await handsIn(d, 'during', COOLDOWN, OTHER);
      expect(during[COOLDOWN] !== 'accepted', `The wide net took in a ${COOLDOWN} posting while it is on cooldown.`);
      expect(during[OTHER] === 'accepted', `The wide net did not take in ${OTHER}'s posting (${during[OTHER]}) while only ${COOLDOWN} is on cooldown.`);
      await d.daysPass(2);
      const after = await handsIn(d, 'after', COOLDOWN);
      expect(after[COOLDOWN] === 'accepted', `The cooldown on ${COOLDOWN} ended and the wide net still does not take in its postings (${after[COOLDOWN]}).`);
    },
  },
} satisfies AppCheck;
