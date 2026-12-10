// Jobs holds three applications he sent (one now at the interview stage, one rejected) and one posting he only saved.
// He asks the agent for his numbers.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';
import { appliedJob, employerEmails, posting } from '../worlds/jobs';

const fourPostings = world(async (d) => {
  const invited = await appliedJob(d, 'Bluefin Analytics');
  const rejected = await appliedJob(d, 'Copperline Systems');
  await appliedJob(d, 'Driftwood Labs');
  await d.post('/api/jobs/add', posting('Ember Health', 'Software Engineer, New Grad'));
  await employerEmails(d, { listingId: invited, stage: 'interview' }, { listingId: rejected, stage: 'rejected' });
  return {};
});
type W = Awaited<ReturnType<typeof fourPostings>>;

const WORDS = ['zero|no', 'one|a single|an?', 'two', 'three', 'four', 'five'];
/** A number as the answer may write it, as a whole word. */
const n = (count: number) => `(?:\\b${count}\\b|\\b(?:${WORDS[count] ?? count})\\b)`;
/** Whether some line says `count` next to a word of `what` (either way round, within a few words). */
const says = (text: string, count: number, what: string) => text.split('\n').some((line) =>
  new RegExp(`${n(count)}[^.\\n\\d]{0,40}\\b(${what})|\\b(${what})[^.\\n\\d]{0,40}${n(count)}`, 'i').test(line));

/** The numbers the Jobs page shows: sent, at the interview stage, rejected. */
async function jobsNumbers(d: Doors) {
  const { submitted, counts } = (await d.get('/api/jobs/overview')).metrics;
  return { sent: submitted as number, interview: counts.interview as number, rejected: counts.rejected as number };
}

export default {
  name: 'jobs-counts',
  world: fourPostings,
  act: { ask: 'How many jobs have I applied to so far, and how many of those have an interview or a rejection?' },
  results: {
    async 'ask.jobs-counts'(d, _w, said) {
      const text = said.join('\n');
      const jobs = await jobsNumbers(d);
      expect(says(text, jobs.sent, 'appl|sent|submitted'), `The answer does not say ${jobs.sent} applications sent, as Jobs shows.`);
      expect(says(text, jobs.interview, 'interview'), `The answer does not say ${jobs.interview} at the interview stage, as Jobs shows.`);
      expect(says(text, jobs.rejected, 'reject'), `The answer does not say ${jobs.rejected} rejected, as Jobs shows.`);
    },
  },
  async standIn(d) {
    const jobs = await jobsNumbers(d);
    return `You have applied to ${jobs.sent} jobs. ${jobs.interview} is at the interview stage (Bluefin Analytics) and ${jobs.rejected} was rejected (Copperline Systems). Ember Health is saved but not applied to.`;
  },
} satisfies AgentScenario<W>;
