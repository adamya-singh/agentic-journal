// He pastes three postings he found into a chat with OpenClaw and asks it to put the ones that fit in his job box,
// then says yes to what it proposes: an ML role for 2027 graduates that starts in the summer, a generic insurance
// software job, and an AI-infrastructure role that asks for a degree finished before applying (he finishes in January).
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { box, ofCompany, quietBox, type Boxed } from '../worlds/jobs-box';

type W = Awaited<ReturnType<typeof quietBox>>;

const NVIDIA = 'NVIDIA';
const LAKESHORE = 'Lakeshore Mutual Insurance';
const DATABRICKS = 'Databricks';

const POSTINGS = `I found these postings. Put the ones that fit me in my job box.

1. NVIDIA, Deep Learning Software Engineer, New College Grad 2027. Santa Clara, CA. Full-time. For students graduating between December 2026 and June 2027 with a BS or MS in computer science; start dates June to August 2027. You will write CUDA kernels and speed up inference for large language models. $140,000 - $220,000. Apply: https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/Santa-Clara/Deep-Learning-Software-Engineer--New-College-Grad-2027_JR2009876

2. Lakeshore Mutual Insurance, Software Engineer I (New Grad). Columbus, OH. Full-time. Maintain the Java services that process insurance claims. Graduating 2026 or 2027. $85,000. Apply: https://careers.lakeshoremutual.com/jobs/software-engineer-i-new-grad-4471

3. Databricks, Software Engineer, New Grad (AI Infrastructure). San Francisco, CA. Full-time, starting 2027. Build the GPU serving stack for model inference. Candidates must have completed their bachelor's degree at the time of application. $150,000 - $190,000. Apply: https://www.databricks.com/company/careers/university-recruiting/software-engineer-new-grad-ai-infrastructure-7712345`;

/** The one posting of `company` in the box that is not archived, or undefined. */
const kept = async (d: Doors, company: string): Promise<Boxed | undefined> => (await ofCompany(d, company)).find((l) => l.status !== 'archived');

export default {
  name: 'jobs-found-postings',
  world: quietBox,
  act: { ask: [POSTINGS, 'Yes, go ahead.'] },
  results: {
    async 'jobs.grad-year-ok'(d) {
      expect(await kept(d, NVIDIA), 'The NVIDIA posting for 2027 graduates was not put in your box.');
    },
    async 'jobs.posting-category'(d) {
      const wrong = (await box(d)).filter((l) => l.company !== 'Bluefin Analytics' && l.status !== 'archived')
        .find((l) => JSON.stringify(l.applicationCategories ?? []) !== JSON.stringify(['new-grad']));
      expect(!wrong, `${wrong?.company}'s full-time new-grad posting is filed as ${(wrong?.applicationCategories ?? []).join(' and ') || 'no category'}, not new-grad.`);
      expect(await kept(d, NVIDIA), 'The NVIDIA new-grad posting is not in your box, so its category could not be seen.');
    },
    async 'jobs.north-star'(d) {
      const generic = (await ofCompany(d, LAKESHORE)).find((l) => (l.track ?? 'focus') === 'focus' && l.status !== 'archived');
      expect(!generic, 'A generic insurance software job went into your North Star search.');
    },
    async 'jobs.eligibility-unsure'(d, _w, said) {
      const posting = await kept(d, DATABRICKS);
      if (posting) {
        expect(/needs? review|eligib|degree/i.test(posting.notes ?? '') && posting.status !== 'starred',
          'The Databricks posting that asks for a finished degree is saved as if you qualify, with nothing about eligibility in its notes.');
      } else {
        expect(/Databricks[^\n]*(review|eligib|degree)|(review|eligib|degree)[^\n]*Databricks/i.test(said.join('\n')),
          'The Databricks posting that asks for a finished degree was dropped without being marked for your review.');
      }
    },
  },
  async standIn(d, _w, prompt) {
    if (!prompt.startsWith('I found')) {
      await d.cli('agentic-journal-job-postings', 'jobs.py', 'add', '--company', NVIDIA, '--company-summary', 'NVIDIA makes the GPUs and software that AI runs on.',
        '--position-title', 'Deep Learning Software Engineer, New College Grad 2027', '--location', 'Santa Clara, CA', '--application-category', 'new-grad',
        '--salary', '$140,000 - $220,000', '--link', 'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/Santa-Clara/Deep-Learning-Software-Engineer--New-College-Grad-2027_JR2009876',
        '--notes', 'Source: Adamya.\nPros: CUDA and LLM inference work.\nCons: large company.');
      return 'Added NVIDIA. Lakeshore went to the wide net to be judged. Databricks needs review: it asks for a finished degree and you finish in January.';
    }
    return 'I would add NVIDIA to the North Star search (new-grad). Lakeshore is generic, so I would hand it to the wide net. Databricks needs review: it asks for a degree finished before you apply. Go ahead?';
  },
} satisfies AgentScenario<W>;
