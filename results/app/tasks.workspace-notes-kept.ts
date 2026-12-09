import { expect, type AppCheck, type Doors } from '../kit/checks';
import { handedTask } from '../worlds/tasks';

/** The task worker's CLI, as the agent runs it. */
const worker = (d: Doors, ...args: string[]) => d.cliOnce('agentic-journal-task-worker', 'task_worker.py', ...args);
type Block = { id: string; kind: string; notes?: string[] };

export default {
  result: 'tasks.workspace-notes-kept',
  ways: {
    async 'he writes under a page of the deck, then the agent shows the deck with its own notes'(d) {
      const { taskId } = await handedTask(d);
      await d.agentFile('rent-talk/deck.pdf', '%PDF-1.4\n% A made-up two-page deck.\n%%EOF\n');
      await worker(d, 'claim');
      const { block } = await worker(d, 'show-file', '--path', 'rent-talk/deck.pdf');
      // He types what he will say under page 2, as the workspace saves it.
      const { rev, blocks } = (await d.post('/api/tasks/hook-work', { taskId, action: 'open' })).data as { rev: string; blocks: Block[] };
      const his = blocks.map((b) => (b.id === block ? { ...b, notes: ['', 'Mention the late fee from October.'] } : b));
      await d.post('/api/tasks/hook-work', { taskId, action: 'save', blocks: his, seen: rev, changed: [block] });
      const notes = await d.agentFile('rent-talk/notes.json', JSON.stringify(['Open with the receipt.', 'Ask for the November copy.']));
      await worker(d, 'show-file', '--path', 'rent-talk/deck.pdf', '--notes-file', notes).catch(() => null);
      const shown = ((await d.post('/api/tasks/hook-work', { taskId, action: 'open' })).data.blocks as Block[]).find((b) => b.id === block);
      expect(shown?.notes?.[1] === 'Mention the late fee from October.', 'The agent showed the deck again and replaced the notes you wrote on it.');
    },
  },
} satisfies AppCheck;
