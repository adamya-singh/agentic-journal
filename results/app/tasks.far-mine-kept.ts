import { expect, type AppCheck, type Doors } from '../kit/checks';
import { agentAdds, farTask } from '../worlds/home';
import { listed } from '../worlds/tasks';

type Task = { id: string; text: string; notesMarkdown?: string };
/** One task on his want-to-do list, where the agent's tasks go. */
const want = async (d: Doors, taskId: string | undefined) =>
  ((await d.get('/api/tasks/list?listType=want-to-do')).tasks as Task[]).find((t) => t.id === taskId);

export default {
  result: 'tasks.far-mine-kept',
  ways: {
    async 'he renames an agent task and adds a note, then the agent updates it'(d) {
      const own = (await d.post('/api/tasks/add', { task: 'Sort the winter clothes', listType: 'have-to-do', notesMarkdown: 'Donate what does not fit.' })).taskId as string;
      const ownBefore = JSON.stringify(await listed(d, own));
      const key = 'inbox:bursar:refund';
      const [{ taskId }] = await agentAdds(d, farTask(key, 'Ask the bursar about the housing refund', 'The refund has not arrived.'));
      const notes = `${(await want(d, taskId))!.notesMarkdown}\n\nCall the bursar on Thursday morning.`;
      await d.post('/api/tasks/update', { taskId, listType: 'want-to-do', newText: 'Chase the housing refund', notesMarkdown: notes });
      await agentAdds(d, farTask(key, 'Ask the bursar about the late housing refund', 'The bursar wrote it is still processing.'));
      const after = await want(d, taskId);
      expect(after?.text === 'Chase the housing refund', 'The agent’s update changed the title you gave its task.');
      expect(after?.notesMarkdown?.includes('Call the bursar on Thursday morning.'), 'The agent’s update removed the note you added to its task.');
      expect(JSON.stringify(await listed(d, own)) === ownBefore, 'The agent’s update changed a task you wrote yourself.');
    },
  },
} satisfies AppCheck;
