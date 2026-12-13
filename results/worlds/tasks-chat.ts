// Worlds for the Tasks results about a task's chat and workspace: a task whose workspace shows two files, and a chat
// turn sent from one of its tabs, as the workspace sends it (`about` names the tab he has open).
import { world, type Doors } from '../kit/checks';
import { listed } from './tasks';

/**
 * His Boston trip task, whose workspace shows two hotel confirmations the agent saved: Harbor Inn (check-in from 2:00
 * PM) and Beacon Suites (check-in from 4:00 PM).
 */
export const twoHotels = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Book the hotel for the Boston trip', listType: 'have-to-do', dueDate: d.today(4) });
  const files = [
    { id: 'harbor-inn', label: 'Harbor Inn confirmation', path: 'boston-trip/harbor-inn.md',
      text: '# Harbor Inn: reservation held\n\nConfirmation HI-20418\nOne queen room, Fri-Sun.\nCheck-in from 2:00 PM. Check-out by 11:00 AM.\n' },
    { id: 'beacon-suites', label: 'Beacon Suites confirmation', path: 'boston-trip/beacon-suites.md',
      text: '# Beacon Suites: reservation held\n\nConfirmation BS-77312\nOne studio, Fri-Sun.\nCheck-in from 4:00 PM. Check-out by noon.\n' },
  ];
  for (const f of files) {
    await d.agentFile(f.path, f.text);
    await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'file', id: f.id, path: f.path } });
  }
  return { taskId, files, task: await listed(d, taskId) };
});

/**
 * He writes in a new chat of the task from the tab he has open, and waits for OpenClaw's turn to end, doing
 * `meanwhile` once a second as he waits (looking at the workspace, say). Its reply.
 */
export async function chatFromTab(d: Doors, taskId: string, text: string, about: object, meanwhile?: () => Promise<void>): Promise<string> {
  const { id } = (await d.post('/api/tasks/brief-chat', { action: 'send', taskId, text, fresh: true, about })).data;
  const step = meanwhile ? 1 : 2;
  for (let waited = 0; waited < 20 * 60; waited += step) {
    await new Promise((resolve) => setTimeout(resolve, step * 1000));
    await meanwhile?.();
    const thread = (await d.get(`/api/tasks/brief-chat?id=${taskId}&list=1&thread=${id}`)).data.thread;
    if (!thread.pending) {
      const last = thread.messages[thread.messages.length - 1];
      return last?.role === 'openclaw' ? last.text : '';
    }
  }
  throw new Error('the chat turn never ended');
}
