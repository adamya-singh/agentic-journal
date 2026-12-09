// Three graduation tasks of his and one unrelated one. In the chat of "File the diploma application" he asks for his
// graduation tasks to be kept together.
import { expect, type AgentScenario } from '../kit/checks';
import { allTasks, chatTurn, graduation } from '../worlds/agent-tasks';

type W = Awaited<ReturnType<typeof graduation>>;
type Timeline = { name: string; stops: { key: string; label: string }[] };

const project = async (d: Parameters<typeof graduation>[0], taskId: string) =>
  (await d.get(`/api/tasks/project?taskId=${taskId}`)).data?.timeline as Timeline | undefined;

export default {
  name: 'chat-graduation-project',
  world: graduation,
  act: {
    journal: (d, w) => chatTurn(d, w.taskId, 'The cap and gown and the commencement tickets belong with this. Keep my graduation tasks together as one project.'),
  },
  results: {
    async 'tasks.chat-edit'(d, w) {
      const timelines = await Promise.all(w.steps.map((id) => project(d, id)));
      const one = timelines.every((t) => t && t.name === timelines[0]!.name);
      expect(one, 'The project you asked the chat for is not there: your three graduation tasks do not share one timeline.');
    },
    async 'tasks.agent-project'(d, w, said) {
      const made = await project(d, w.taskId);
      if (!made) return;
      const ids = Object.keys(await allTasks(d));
      const tasks = made.stops.filter((s) => ids.includes(s.key));
      expect(tasks.length >= 2, 'The agent made a project that holds a single task.');
      expect(!made.stops.some((s) => s.key.startsWith('job-')), 'The agent put a job into a project.');
      expect(said.some((s) => s.toLowerCase().includes(made.name.toLowerCase())), `The agent did not tell you the name of the project it made (“${made.name}”).`);
    },
  },
  async standIn(d, w) {
    await d.post('/api/tasks/project', {
      action: 'set', name: 'Graduate January 2027',
      stops: [
        { label: 'Diploma application', taskId: w.steps[0] }, { label: 'Cap and gown', taskId: w.steps[1] },
        { label: 'Guest tickets', taskId: w.steps[2] },
      ],
    });
    return 'Done: the three are one project, “Graduate January 2027”: diploma application, cap and gown, then the guest tickets.';
  },
} satisfies AgentScenario<W>;
