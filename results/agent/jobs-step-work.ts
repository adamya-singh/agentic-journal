// Northwind Robotics sent him an online assessment; from the OA step's tab in the job's thread he asks OpenClaw for a
// prep sheet.
import { expect, type AgentScenario } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { jobWithOaStep, workspaceOf } from '../worlds/agent-jobs';

type W = Awaited<ReturnType<typeof jobWithOaStep>>;

const ASK = 'Make me a short prep sheet for this online assessment.';

export default {
  name: 'jobs-step-work',
  world: jobWithOaStep,
  act: { journal: async (d, w) => void (await chatsIn(d, w.job, ASK, { kind: 'work', label: 'Online assessment', step: w.step })) },
  results: {
    async 'jobs.step-work'(d, w) {
      expect(await workspaceOf(d, w.step) !== w.stepBefore, 'The prep you asked for from the OA step’s tab is not in that step’s workspace.');
      expect(await workspaceOf(d, w.job) === w.jobBefore, 'The prep you asked for from the OA step’s tab landed in the job’s own workspace.');
    },
  },
  async standIn(d, w) {
    await d.post('/api/tasks/workspace', {
      taskId: w.step, action: 'block',
      block: { kind: 'checklist', id: 'oa-prep', label: 'OA prep', body: '- [ ] Two medium array problems, timed\n- [ ] One graph problem\n- [ ] Read the OA rules again' },
    });
    return 'Put a prep checklist in the OA step’s workspace.';
  },
} satisfies AgentScenario<W>;
