import { expect, type AppCheck } from '../kit/checks';
import { appliedJob, employerEmails } from '../worlds/jobs';

type Process = { listingId?: string; notes: { title: string }[] };

export default {
  result: 'jobs.casebook',
  ways: {
    async 'two processes, one with a note'(d) {
      const bluefin = await appliedJob(d, 'Bluefin Analytics');
      const copperline = await appliedJob(d, 'Copperline Systems');
      await employerEmails(d, { listingId: bluefin, stage: 'interview' }, { listingId: copperline, stage: 'assessment' });
      await d.post('/api/jobs/interviews', {
        action: 'save-note', process: `listing:${bluefin}`, title: 'Recruiter call', kind: 'prep', body: 'They use Rust and Postgres.',
      });
      const processes = (await d.get('/api/jobs/interviews')).data.processes as Process[];
      const shown = (id: string) => processes.find((p) => p.listingId === id);
      expect(shown(bluefin) && shown(copperline), 'Interviews does not list every process that heard back.');
      expect(shown(bluefin)!.notes.some((n) => n.title === 'Recruiter call'), 'Interviews does not show the note you saved on its process.');
    },
    async 'the agent writes a post-mortem'(d) {
      const bluefin = await appliedJob(d, 'Bluefin Analytics');
      await employerEmails(d, { listingId: bluefin, stage: 'interview' });
      const file = await d.agentFile('interviews/bluefin-post-mortem.md', '# Round 1\n\nThe SQL question took too long; practise window functions.\n');
      await d.journal('interviews.ts', 'note', '--process', `listing:${bluefin}`, '--title', 'Round 1 post-mortem', '--kind', 'post-mortem', '--file', file);
      const process = ((await d.get('/api/jobs/interviews')).data.processes as Process[]).find((p) => p.listingId === bluefin);
      expect(process?.notes.some((n) => n.title === 'Round 1 post-mortem'), 'Interviews does not show the post-mortem the agent wrote on its process.');
    },
  },
} satisfies AppCheck;
