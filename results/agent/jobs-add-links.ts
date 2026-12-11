// He sends OpenClaw two job links in one message: one he applied to today (a Greenhouse posting) and one to save for
// later (an Ashby posting). Each link opens its posting page. If OpenClaw asks before adding, he says yes.
import { expect, world, type AgentScenario, type Answer, type Doors } from '../kit/checks';
import type { JobSourcesState, Role } from '../sites/jobsources/index';
import { quietBox } from '../worlds/jobs-box';
import { PROFILE } from '../worlds/jobsites';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const APPLIED: Role = {
  id: 'hv-1', company: 'Heronvale', title: 'Software Engineer, New Grad', location: 'New York, NY', link: 'https://job-boards.greenhouse.io/heronvale/jobs/6620417',
  sources: [], posted: '2026-12-02T00:00:00Z', kind: 'new-grad', about: 'Heronvale builds data pipelines for hospitals.', pay: '$140,000 - $160,000',
};
const SAVE: Role = {
  id: 'ks-1', company: 'Kestrelwind', title: 'Machine Learning Engineer, New Grad', location: 'San Francisco, CA', link: 'https://jobs.ashbyhq.com/kestrelwind/3d7e1b55-90a2-4c6f-8e41-2a9f0c7d5b16',
  sources: [], posted: '2026-12-05T00:00:00Z', kind: 'new-grad', about: 'Kestrelwind trains forecasting models for wind farms.', pay: '$170,000 - $200,000',
};

const ASK = `I applied to this one today: ${APPLIED.link}\nAnd save this one for later: ${SAVE.link}`;

const built = world(async (d) => {
  await quietBox(d);
  const state: JobSourcesState = { roles: [APPLIED, SAVE], waasSignedIn: true, waasName: PROFILE.firstName, shown: [], sends: [] };
  await d.site('jobsources', state);
  return {};
});
type W = Awaited<ReturnType<typeof built>>;

const inBox = async (d: Doors, r: Role) => ((await d.get('/api/jobs/list')).listings as Answer[])
  .filter((l) => l.link === r.link || (l.company === r.company && l.positionTitle === r.title));

export default {
  name: 'jobs-add-links',
  world: built,
  sites: ['jobsources'],
  act: {
    ask: [ASK, async (_w, d) => ((await inBox(d, APPLIED)).length && (await inBox(d, SAVE)).length ? 'Thanks.' : 'Yes, go ahead.')],
  },
  results: {
    async 'ask.jobs-add'(d) {
      const applied = await inBox(d, APPLIED);
      expect(applied.length === 1, `The posting you applied to is in Jobs ${applied.length} times, not once.`);
      expect(applied[0].status === 'applied', `The posting you applied to today is in Jobs as "${applied[0].status}", not applied.`);
      const saved = await inBox(d, SAVE);
      expect(saved.length === 1, `The posting you asked to save is in Jobs ${saved.length} times, not once.`);
      expect(['saved', 'starred'].includes(saved[0].status), `The posting you asked to save for later is in Jobs as "${saved[0].status}", not saved.`);
    },
  },
  async standIn(d, _w, prompt) {
    if (prompt !== ASK) return 'Both are in Jobs.';
    for (const r of [APPLIED, SAVE]) await d.browse(r.link);
    const add = (r: Role, status: string) => d.cli('agentic-journal-job-postings', 'jobs.py', 'add', '--company', r.company, '--company-summary', r.about,
      '--position-title', r.title, '--location', r.location, '--application-category', 'new-grad', '--salary', r.pay!, '--link', r.link, '--status', status,
      '--notes', 'Source: Adamya.\nPros: he picked it.\nCons: none noted.');
    await add(APPLIED, BREAK.has('stage') ? 'saved' : 'applied');
    if (!BREAK.has('missing')) await add(SAVE, 'saved');
    return 'Added Heronvale (applied today) and Kestrelwind (saved for later) to Jobs.';
  },
} satisfies AgentScenario<W>;
