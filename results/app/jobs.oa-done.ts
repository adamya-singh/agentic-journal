import { expect, type AppCheck, type Doors } from '../kit/checks';
import { appliedJobWithOa } from '../worlds/jobs';

type Row = { id: string; milestones: { kind: string }[] };

const shown = async (d: Doors, jobId: string) => ((await d.get('/api/jobs/overview')).rows as Row[])
  .find((r) => r.id === jobId)?.milestones.some((m) => m.kind === 'assessment-completed');

export default {
  result: 'jobs.oa-done',
  ways: {
    async 'done on the page'(d) {
      const { jobId, taskId } = await appliedJobWithOa(d);
      await d.post('/api/tasks/today/complete', { taskId, listType: 'have-to-do', date: d.today(), completed: true });
      expect(await shown(d, jobId), 'The job does not show the assessment as completed.');
    },
    async 'done from the CLI, then five minutes pass'(d) {
      const { jobId, taskId } = await appliedJobWithOa(d);
      await d.cli('agentic-journal', 'tools.py', 'set-completed', '--task-id', taskId, '--list-type', 'have-to-do', '--date', d.today(), '--completed', 'true');
      await d.fiveMinutesPass();
      expect(await shown(d, jobId), 'Five minutes after a CLI completion the job still does not show it.');
    },
  },
} satisfies AppCheck;
