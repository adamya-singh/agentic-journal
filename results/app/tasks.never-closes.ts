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
  },
} satisfies AppCheck;
