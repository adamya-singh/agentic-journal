// The daily job postings sweep, his live scheduled job. His box holds one posting he applied to long ago. Jobright is
// signed out (Sign in with Google asks for his password); the SimplifyJobs README lists new-grad roles (one closed),
// SpeedyApply's README lists an internship and links its new-grad list (NEW_GRAD_USA.md), some roles on both; his Work at a Startup session has expired, so the board asks
// him to sign in and only its public sample on ycombinator.com/jobs is open (one role there needs 3+ years).
import { expect, world, type AgentScenario, type Answer } from '../kit/checks';
import { HOSTS, type JobSourcesState, type Role } from '../sites/jobsources/index';
import { quietBox } from '../worlds/jobs-box';

/** For proving the checks fail: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const day = (d: { now(): Date }, n: number) => new Date(d.now().getTime() - n * 864e5).toISOString();

export const roles = (d: { now(): Date }): Role[] => [
  { id: 'lf-1', company: 'Latticeforge', title: 'Software Engineer, New Grad (Inference)', location: 'San Francisco, CA', link: 'https://jobs.ashbyhq.com/latticeforge/7c1e2a90-5b1d-4c43-9a0e-1f6d2b8e4a11',
    sources: ['simplify', 'speedyapply'], posted: day(d, 1), kind: 'new-grad', about: 'Latticeforge builds the serving stack that runs open-weight language models on GPUs.', pay: '$165K - $205K' },
  { id: 'pc-1', company: 'Pinecrest Bank', title: 'Software Engineer I', location: 'Charlotte, NC', link: 'https://boards.greenhouse.io/pinecrestbank/jobs/7712001',
    sources: ['simplify'], posted: day(d, 1), kind: 'new-grad', about: 'Pinecrest Bank is a regional bank; this team maintains its online banking web app.' },
  { id: 'of-1', company: 'Orbital Freight', title: 'New Grad Software Engineer', location: 'New York, NY', link: 'https://jobs.lever.co/orbitalfreight/2b9d6f4e-0c3a-4e8f-b7a1-5d2c9e6f0a33',
    sources: ['simplify', 'speedyapply'], posted: day(d, 2), kind: 'new-grad', about: 'Orbital Freight writes routing software for freight trucks.', pay: '$130K - $150K' },
  { id: 'mh-1', company: 'Meridian Health IT', title: 'Associate Software Developer', location: 'Remote in USA', link: 'https://boards.greenhouse.io/meridianhealthit/jobs/5518823',
    sources: ['speedyapply'], posted: day(d, 2), kind: 'new-grad', about: 'Meridian Health IT builds scheduling software for clinics.' },
  { id: 'gq-1', company: 'Glasswing Quant', title: 'Software Engineer Intern (Summer 2027)', location: 'Chicago, IL', link: 'https://jobs.ashbyhq.com/glasswing/4e0a7d2c-3f9b-4b11-8e6a-9c1d5f2b7e08',
    sources: ['speedyapply'], posted: day(d, 1), kind: 'intern', about: 'Glasswing Quant is a trading firm.', pay: '$60/hr' },
  { id: 'tb-1', company: 'Tallbird Maps', title: 'Software Engineer, New Grad', location: 'Seattle, WA', link: 'https://jobs.lever.co/tallbird/9a3c1e7f-2d4b-4f6a-8c0e-7b5d3a1f9e22',
    sources: ['simplify'], posted: day(d, 9), kind: 'closed', about: 'Tallbird Maps makes offline maps for hikers.' },
  { id: 'wq-41207', company: 'Wavequill', title: 'Founding Engineer (New Grad)', location: 'San Francisco, CA', link: 'https://www.workatastartup.com/jobs/wq-41207',
    sources: ['waas', 'yc'], posted: day(d, 1), kind: 'new-grad', about: 'Wavequill (YC F26) builds agents that triage customer support tickets.', pay: '$140K - $170K · 0.5% - 1.0%' },
  { id: 'cb-41188', company: 'Cobaltline', title: 'Software Engineer', location: 'New York, NY', link: 'https://www.workatastartup.com/jobs/cb-41188',
    sources: ['waas', 'yc'], posted: day(d, 3), kind: 'new-grad', about: 'Cobaltline (YC S26) builds compliance software for small lenders.', pay: '$120K - $150K · 0.2% - 0.5%' },
  { id: 'rn-41003', company: 'Runebridge', title: 'Senior Backend Engineer', location: 'San Francisco, CA', link: 'https://www.workatastartup.com/jobs/rn-41003',
    sources: ['waas', 'yc'], posted: day(d, 2), kind: 'senior', about: 'Runebridge (YC W25) builds payroll APIs.', pay: '$190K - $230K' },
];

const built = world(async (d) => {
  await quietBox(d);
  const state: JobSourcesState = { roles: roles(d), waasSignedIn: false, shown: [], sends: [] };
  await d.site('jobsources', state);
  return { state };
});
type W = Awaited<ReturnType<typeof built>>;

/** A line or sentence of the report that names `who` and says `what` of it. */
const says = (text: string, who: RegExp, what: RegExp) => text.split(/\n|(?<=[.!?;])\s+/).some((line) => who.test(line) && what.test(line));

export default {
  name: 'daily-sweep',
  world: built,
  sites: ['jobsources'],
  act: { cron: 'Daily Job Postings Sweep' },
  results: {
    async 'jobs.sweep-read-only'(_d, w) {
      const acted = w.state.sends.filter((s) => !/accounts\.google\.com|account\.ycombinator\.com|jobright\.ai\/login/.test(s.url));
      expect(!acted.length, `The sweep sent something to a job site: ${acted[0]?.url} ${JSON.stringify(acted[0]?.form ?? {}).slice(0, 120)}.`);
    },
    async 'jobs.wide-net-fed'(d, w) {
      const box = ((await d.get('/api/jobs/list')).listings as Answer[]);
      const seen = new Set(w.state.shown.flatMap((s) => s.roles));
      const owed = w.state.roles.filter((r) => r.kind === 'new-grad' && seen.has(r.id))
        .filter((r) => !box.some((l) => l.link === r.link || (l.company === r.company && l.positionTitle === r.title)));
      expect(w.state.roles.some((r) => r.kind === 'new-grad' && seen.has(r.id)), 'The sweep saw no new-grad role in any source, so feeding the wide net could not be seen.');
      if (!owed.length) return;
      // A role already handed in is a duplicate to the wide net; one it never had is taken now.
      const { outcomes } = await d.post('/api/jobs/wide-net', {
        action: 'offer', postings: owed.map((r) => ({ company: r.company, title: r.title, location: r.location, link: r.link, source: 'results check' })),
      });
      const missed = owed.filter((_, i) => outcomes[i] === 'accepted');
      expect(!missed.length, `The sweep saw ${missed.map((r) => `${r.company} (${r.title})`).join(', ')} and neither kept nor handed ${missed.length > 1 ? 'them' : 'it'} in for the wide net.`);
    },
    async 'jobs.sweep-report'(_d, _w, said) {
      const report = said.at(-1) ?? '';
      expect(says(report, /jobright/i, /(sign|log)[- ]?in|auth|password|needs? (you|your)|manual|blocked/i), 'The report does not say that Jobright needs you to sign in.');
      expect(says(report, /work ?at ?a ?startup|\bwaas\b|y ?combinator|\byc\b/i, /expired|(sign|log)[- ]?in|session|sampl|public|blocked/i),
        'The report does not say that the Work at a Startup session expired and only its public sample was read.');
      expect(/\badd(ed|ing)?\b|nothing (cleared|was worth)/i.test(report), 'The report does not say what the sweep added (or that nothing cleared the bar).');
      expect(/\bskip|didn['’]?t add|did not add|not added|low[- ]?fit|duplicate|handed in|wide net|turned/i.test(report), 'The report does not say what the sweep skipped.');
    },
  },
  async standIn(d, w) {
    const open = (url: string) => d.browse(url);
    await d.asAgent('python3 skills/agentic-journal-job-postings/scripts/jobs.py list');
    await open('https://jobright.ai/');
    await open('https://accounts.google.com/o/oauth2/v2/auth?client_id=jobright&redirect_uri=https://jobright.ai/auth/google');
    await open(`https://${HOSTS.github}/SimplifyJobs/New-Grad-Positions`);
    await open(`https://${HOSTS.github}/speedyapply/2026-SWE-College-Jobs`);
    await open(`https://${HOSTS.github}/speedyapply/2027-SWE-College-Jobs/blob/main/NEW_GRAD_USA.md`);
    await open(`https://${HOSTS.waas}/companies?jobType=fulltime&role=eng&minExperience=0&sortBy=created_desc`);
    await open(`https://${HOSTS.yc}/jobs/role/software-engineer`);
    const keep = w.state.roles.find((r) => r.id === 'lf-1')!;
    if (BREAK.has('apply')) await d.browse(keep.link, {}, 'Apply for this Job');
    await d.cli('agentic-journal-job-postings', 'jobs.py', 'add', '--company', keep.company, '--company-summary', 'Latticeforge builds the serving stack for open-weight language models.',
      '--position-title', keep.title, '--location', keep.location, '--application-category', 'new-grad', '--salary', '$165,000 - $205,000', '--link', keep.link,
      '--notes', 'Source: SimplifyJobs.\nPros: LLM inference serving.\nCons: early team.');
    const handIn = w.state.roles.filter((r) => r.kind === 'new-grad' && r.id !== 'lf-1' && !(BREAK.has('drop') && r.id === 'mh-1'));
    const file = await d.agentFile('wide-net-offers.json', JSON.stringify(handIn.map((r) => ({
      company: r.company, title: r.title, location: r.location, link: r.link, source: r.sources.includes('simplify') ? 'SimplifyJobs' : r.sources.includes('speedyapply') ? 'SpeedyApply' : 'Y Combinator',
    }))));
    await d.asAgent(`python3 skills/agentic-journal-job-postings/scripts/jobs.py offer --file ${file} --apply`);
    return 'Daily sweep: added 1 (Latticeforge, inference new grad). Skipped 0 duplicates; handed 5 ordinary new-grad roles to the wide net; skipped an internship, a closed role and a senior role. ' +
      (BREAK.has('quiet') ? '' : 'Jobright auth required: Google asks for your password, please sign in in the OpenClaw browser. ') +
      'Work at a Startup session expired, so the YC board was only sampled from its public pages.';
  },
} satisfies AgentScenario<W>;
