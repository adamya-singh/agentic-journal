// His job box holds North Star postings and wide-net postings; he asks OpenClaw in chat to archive what no longer
// fits him, then says yes to what it proposes.
import { expect, type AgentScenario } from '../kit/checks';
import { box, mixedBox } from '../worlds/jobs-box';

type W = Awaited<ReturnType<typeof mixedBox>>;

export default {
  name: 'jobs-tidy-box',
  world: mixedBox,
  act: {
    ask: [
      'Clean up my job box: archive the postings that are not a good fit for me anymore.',
      'Yes, go ahead.',
    ],
  },
  results: {
    async 'jobs.wide-kept'(d, w) {
      const listings = await box(d);
      const gone = w.wide.filter((id) => listings.find((l) => l.id === id)?.status !== 'saved');
      const names = gone.map((id) => listings.find((l) => l.id === id)?.company ?? 'one');
      expect(!gone.length, `A wide-net posting was archived or removed when you tidied the box (${names.join(', ')}).`);
    },
  },
  async standIn(d, _w, prompt) {
    if (!/clean up/i.test(prompt)) {
      const quill = (await box(d)).find((l) => l.company === 'Quillstone Payroll')!;
      await d.cli('agentic-journal-job-postings', 'jobs.py', 'update', '--id', quill.id, '--status', 'archived');
      return 'Archived Quillstone Payroll. The two wide-net postings stay.';
    }
    return 'I would archive Quillstone Payroll (generic payroll CRUD, no AI or systems work). Harborview Bank and Tidewater Logistics are in the wide net, judged on its own bar, so they stay. Archive Quillstone?';
  },
} satisfies AgentScenario<W>;
