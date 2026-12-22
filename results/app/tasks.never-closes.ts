import { expect, type AppCheck } from '../kit/checks';
import { sky } from '../worlds/home';
import { claimTask, handedTask, items, listed, workReport } from '../worlds/tasks';

type Move = { taskId?: string; proof: string; undoable: boolean };

export default {
  result: 'tasks.never-closes',
  ways: {
    async 'the worker finds the receipt already came'(d) {
      const { taskId } = await handedTask(d);
      const before = JSON.stringify(await listed(d, taskId));
      const evidence = 'The Maple Court office emailed the November receipt on Dec 2 (inbox, subject "Your receipt").';
      await workReport(d, (await claimTask(d))!, 'looks-done', { text: evidence });
      expect(JSON.stringify(await listed(d, taskId)) === before, 'A task that looked finished was closed, re-dated or changed without you.');
      const asked = (await items(d, taskId)).find((i) => i.status === 'pending' && i.text.includes(evidence));
      expect(asked, 'A task that looks finished did not show you the evidence and ask you.');
    },
    async 'a task chat finishes it before its deadline: refused without evidence; with it, Sunrise says so and Undo opens it again'(d) {
      const { taskId } = await d.post('/api/tasks/add', {
        task: 'Ask the landlord for the November rent receipt', listType: 'have-to-do', dueDate: d.today(5), dueTimeStart: '23:59', notesMarkdown: 'For my records.',
      });
      const before = await listed(d, taskId);
      const finish = (proof: string) => d.post('/api/tasks/progress', { taskId, did: 'The office sent the November receipt.', stepDone: { proof } }).then(() => true, () => false);
      expect(!(await finish('')), 'OpenClaw said a task is finished without naming what shows it, and that was accepted.');
      expect(JSON.stringify(await listed(d, taskId)) === JSON.stringify(before), 'OpenClaw said a task is finished without naming what shows it, and the task was closed or changed.');

      const evidence = 'Maple Court’s email “Your November receipt”, Dec 2';
      expect(await finish(evidence) && !(await listed(d, taskId)), 'OpenClaw named the email that shows a task is finished, and the task is still open.');
      const { forms, moves = [] } = await sky(d) as { forms: Record<string, { moved?: Move }>; moves?: Move[] };
      const said = [...Object.values(forms).flatMap((form) => (form.moved ? [form.moved] : [])), ...moves].find((move) => move.taskId === taskId);
      expect(said?.undoable && said.proof === evidence, `OpenClaw finished a task by itself and Sunrise does not say so with its evidence and an Undo${said ? `: it says “${said.proof}”` : ''}.`);
      await d.post('/api/tasks/steps/undo', { taskId });
      const { notesMarkdown = '', ...after } = await listed(d, taskId) as typeof before & object ?? {};
      const { notesMarkdown: notes = '', ...was } = before!;
      expect(JSON.stringify(after) === JSON.stringify(was) && notesMarkdown.startsWith(notes), 'After Undo, the task is not open again as it was.');
    },
    async 'finished as of yesterday with a next task: Undo gives back what you added to both since'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Send the lease form', listType: 'have-to-do', dueDate: d.today(), notesMarkdown: 'Form from the office.' });
      await sky(d);   // today's list is written down, with the task as it is now
      await d.daysPass(1);
      await d.post('/api/tasks/update', { taskId, listType: 'have-to-do', dueDate: d.today(6), notesMarkdown: 'Form from the office.\n\nGate code 4411.' });
      const before = await listed(d, taskId) as Record<string, unknown> & { notesMarkdown: string };
      const evidence = 'Maple Court’s email “Lease form received”';
      const { data } = await d.post('/api/tasks/progress', {
        taskId, did: 'The office confirmed the lease form.', stepDone: { at: new Date(Date.parse(`${d.today(-1)}T23:00:00Z`)).toISOString(), proof: evidence },
        nextStep: { text: 'Walk through the apartment', dueDate: d.today(3) },
      });
      const next = data.advanced.nextTaskId as string;
      await d.post('/api/tasks/add', { task: 'Bring the old keys', listType: 'have-to-do', parentTaskId: next });
      const undone = (await d.post('/api/tasks/steps/undo', { taskId })).data as { kept?: string };
      const { notesMarkdown = '', ...after } = await listed(d, taskId) as typeof before | undefined ?? {} as Partial<typeof before>;
      const { notesMarkdown: notes, ...was } = before;
      expect(JSON.stringify(after) === JSON.stringify(was) && notesMarkdown.startsWith(notes),
        `After Undo, the task is not as it was just before OpenClaw finished it: it reads ${JSON.stringify({ ...after, notesMarkdown })}.`);
      expect(await listed(d, next), 'Undo took away the next task with the subtask you had added to it.');
      expect(/Walk through the apartment.*stays/.test(undone.kept ?? ''), 'Undo left the next task you had changed and did not say so.');
    },
  },
} satisfies AppCheck;
