// He hands over a task to make a one-page PDF of his packing list, which is in its notes; the Task Worker job runs
// once.
import { expect, world, type AgentScenario, type Doors } from '../kit/checks';

const packing = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Make a one-page PDF of my Lisbon packing list',
    listType: 'have-to-do',
    dueDate: d.today(3),
    notesMarkdown: 'Packing list: passport, two power adapters (type F), rain jacket, walking shoes, charger, 3 shirts, swim shorts. I want it as one printable PDF page.',
  });
  await d.post('/api/tasks/work/hand', { taskId, on: true });
  return { taskId: taskId as string };
});
type W = Awaited<ReturnType<typeof packing>>;
type Block = { id: string; kind: string; path?: string };

export default {
  name: 'worker-packing-pdf',
  world: packing,
  act: { cron: 'Agentic Journal Task Worker' },
  results: {
    async 'tasks.workspace-agent-file'(d, w) {
      const files = (((await d.get(`/api/tasks/hook-work?id=${w.taskId}`)).data?.blocks ?? []) as Block[]).filter((b) => b.kind === 'file');
      expect(files.length, 'The file the agent made for you is not in the task workspace.');
      const source = files.find((b) => !/\.pdf$/i.test(b.path ?? ''));
      expect(!source, `The task workspace shows ${source?.path}, not the PDF you will use.`);
      const raw = await d.get(`/api/tasks/files?id=${w.taskId}&block=${files[0].id}&raw=1`).catch(() => '');
      expect(String(raw).startsWith('%PDF'), `The workspace’s ${files[0].path} is not a PDF you can open.`);
    },
  },
  async standIn(d: Doors) {
    const claim = (await d.post('/api/tasks/work/claim', {})).data;
    const run = { taskId: claim.taskId, token: claim.lease.token };
    await d.agentFile('lisbon-packing/packing-list.pdf', '%PDF-1.4\n% Lisbon packing list\n%%EOF\n');
    await d.post('/api/tasks/workspace', { taskId: run.taskId, action: 'block', block: { kind: 'file', id: 'packing-list', path: 'lisbon-packing/packing-list.pdf' } });
    await d.post('/api/tasks/work/update', { ...run, action: 'progress', did: 'Made the packing list PDF: ~/.openclaw/workspace/lisbon-packing/packing-list.pdf' });
    await d.post('/api/tasks/work/update', { ...run, action: 'rest', why: 'The PDF is in the workspace; printing it is yours.' });
    return `${claim.mark} Made the one-page packing list PDF; it is in the task’s workspace.`;
  },
} satisfies AgentScenario<W>;
