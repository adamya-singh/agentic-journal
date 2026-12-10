import { expect, type AppCheck, type Doors, type Screen } from '../kit/checks';
import { appliedJob, claim, employerEmails, posting, report } from '../worlds/jobs';

/** The Board's stages, as its table's switch names them, and the one company the world puts in each. */
const WHERE: [string, string][] = [
  ['Needs you', 'Bluefin Analytics'],
  ['Queued', 'Copperline Systems'],
  ['Applying', 'Harbor Freight Labs'],
  ['Submitted', 'Driftwood Labs'],
  ['Heard back', 'Ember Health'],
  ['Closed', 'Granite Robotics'],
  ['Archived', 'Fjord Mobility'],
];
const BLOCKER = 'Verify your identity with ID.me before the application can continue.';

/** One posting in every stage: a blocked one, a queued one, one being applied to, sent, answered, closed, set aside. */
async function everyStage(d: Doors) {
  await d.post('/api/jobs/applications/control', { action: 'start' });
  const add = async (company: string) => (await d.post('/api/jobs/add', posting(company, 'Software Engineer, New Grad'))).listing.id as string;
  await add('Bluefin Analytics');
  await report(d, (await claim(d))!, 'awaiting-action', { prompt: BLOCKER });
  await add('Granite Robotics');
  await report(d, (await claim(d))!, 'closed', { reason: 'The posting says it is no longer accepting applications.' });
  await add('Harbor Freight Labs');
  await claim(d);
  await add('Copperline Systems');
  await d.post('/api/jobs/update', { id: await add('Fjord Mobility'), status: 'archived' });
  await appliedJob(d, 'Driftwood Labs');
  await employerEmails(d, { listingId: await appliedJob(d, 'Ember Health'), stage: 'interview' });
}

/** The companies the Board's table lists under each stage, pressing each stage in its switch in turn. */
async function tableByStage(s: Screen): Promise<Map<string, string[]>> {
  const table = 'section[aria-labelledby="postings-heading"]';
  const shown = new Map<string, string[]>();
  for (const [stage] of WHERE) {
    await s.press(`css=${table} [aria-label="Stage"] button:text-matches("^${stage}\\\\b")`);
    await s.see(`css=#postings-heading:text-is("${stage}")`);
    shown.set(stage, (await s.boxes(`${table} li .co`)).map((row) => row.text));
  }
  return shown;
}

export default {
  result: 'jobs.board-stage',
  ways: {
    async 'one posting in every stage, one of them blocked on an identity check'(d) {
      await everyStage(d);
      const s = await d.screen('/jobs');
      const shown = await tableByStage(s);
      for (const [stage, company] of WHERE) {
        const under = [...shown].filter(([, companies]) => companies.includes(company)).map(([name]) => name);
        expect(under.length === 1 && under[0] === stage,
          under.length === 0 ? `${company} (${stage}) is in no stage on the Board.`
            : `${company} (${stage}) is on the Board under ${under.join(' and ')}.`);
      }
      const needsYou = await s.text('section[aria-labelledby="needs-you-heading"]');
      expect(needsYou.includes('Bluefin Analytics'), 'Needs you does not list the application blocked on your identity check.');
      const others = WHERE.slice(1).map(([, company]) => company).filter((company) => needsYou.includes(company));
      expect(!others.length, `Needs you lists ${others.join(', ')}, which wait on nothing from you.`);
    },
  },
} satisfies AppCheck;
