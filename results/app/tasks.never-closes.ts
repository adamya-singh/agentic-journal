import { expect, type AppCheck, type Doors } from '../kit/checks';
import { sky } from '../worlds/home';
import { claimTask, handedTask, items, listed, haveToDo, workReport } from '../worlds/tasks';

type Move = { taskId?: string; proof: string; undoable: boolean };
const EVIDENCE = 'Maple Court’s email “Your November receipt”, Dec 2';

/** A task he never handed to OpenClaw, due in five days, and how his list shows it. */
async function receiptTask(d: Doors) {
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Ask the landlord for the November rent receipt', listType: 'have-to-do', dueDate: d.today(5), dueTimeStart: '23:59', notesMarkdown: 'For my records.',
  });
  return { taskId: taskId as string, before: JSON.stringify(await listed(d, taskId)) };
}

/** OpenClaw says from a chat what it found that shows the task is finished; what it was answered, null when refused. */
const found = (d: Doors, taskId: string, proof: string, follows: object = {}): Promise<{ asked: string | null; advanced: object | null } | null> =>
  d.post('/api/tasks/progress', { taskId, did: 'The office sent the November receipt.', stepDone: { proof }, ...follows }).then((r) => r.data, () => null);

type Card = { id: string; taskId: string; status: string; proposal?: { evidence: string[]; next?: { text?: string; dueDate?: string } } };
/** The "looks done" cards of a task that wait for his answer, as Sunrise reads them. */
const cards = async (d: Doors, taskId: string) => ((await d.get('/api/tasks/late-check')).data.records as Card[]).filter((r) => r.taskId === taskId && r.status === 'proposed');
/** What the card's buttons send. */
const press = (d: Doors, card: Card, button: 'Done' | 'Not yet') => d.post('/api/tasks/late-check', { action: button === 'Done' ? 'accept' : 'decline', id: card.id });

/** The task is as it was, with nothing but Progress added to its notes. */
function asBefore(task: object | undefined, before: string): boolean {
  const { notesMarkdown = '', ...after } = (task ?? {}) as { notesMarkdown?: string };
  const { notesMarkdown: notes, ...was } = JSON.parse(before);
  return JSON.stringify(after) === JSON.stringify(was) && notesMarkdown.startsWith(notes);
}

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
    async 'a task chat finds the email: the task stays, one card on Sunrise shows it; Done makes the whole move and Undo gives all of it back'(d) {
      const { taskId, before } = await receiptTask(d);
      expect(!(await found(d, taskId, '')), 'OpenClaw said a task is finished without naming what shows it, and that was accepted.');
      const nextStep = { text: 'File the rent receipts', dueDate: d.today(8) };
      const answer = await found(d, taskId, EVIDENCE, { nextStep });
      await found(d, taskId, EVIDENCE, { nextStep });
      expect(JSON.stringify(await listed(d, taskId)) === before, 'OpenClaw found an email that shows a task is finished, and closed or changed the task without you.');
      expect(answer?.asked && !answer.advanced, 'OpenClaw was not told that you are asked and the task is still open, so it can tell you it is done.');

      const [card, ...more] = await cards(d, taskId);
      expect(card && !more.length, `The task that looks finished has ${card ? more.length + 1 : 0} cards on Sunrise, not one.`);
      expect(card.proposal?.evidence.includes(EVIDENCE) && card.proposal.next?.text === nextStep.text, 'The card does not say what OpenClaw found and what follows.');
      const { undo } = await press(d, card, 'Done');
      const next = (await haveToDo(d)).find((t) => t.text === nextStep.text);
      expect(!(await listed(d, taskId)) && next?.dueDate === nextStep.dueDate, 'You pressed Done on the card, and the task is still open or its next step was not made.');
      await d.post('/api/tasks/done-at/undo', undo);
      expect(asBefore(await listed(d, taskId), before) && !(await listed(d, next!.id)), 'After Undo, the task is not open again as it was, or its next step is still there.');
    },
    async 'the card on the page: what he reads, one press on Done, and Undo'(d) {
      const { taskId, before } = await receiptTask(d);
      await found(d, taskId, EVIDENCE, { nextStep: { text: 'File the rent receipts', dueDate: d.today(8) } });
      const s = await d.screen('/');
      await s.settle();
      await s.press('css=.chip.claw');
      const said = (await s.text('.sro .hz-bub')).replace(/\s+/g, ' ');
      expect(/Looks done/.test(said) && said.includes(EVIDENCE) && said.includes('File the rent receipts') && /Done.*Not yet/.test(said), `The card in OpenClaw’s tray does not show the evidence, what follows, Done and Not yet. It says: ${said}`);
      await s.press('css=.sro .hz-bub button.y');
      expect(!(await listed(d, taskId)), 'You pressed Done on the card, and the task is still open.');
      await s.press('Undo');
      expect(asBefore(await listed(d, taskId), before), 'After Undo, the task is not open again as it was.');
    },
    async 'Not yet: the task stays as it was, the same email is not asked about again, a new one is'(d) {
      const { taskId, before } = await receiptTask(d);
      await found(d, taskId, EVIDENCE);
      const [card] = await cards(d, taskId);
      expect(card, 'OpenClaw found an email that shows a task is finished, and you were not asked.');
      await press(d, card, 'Not yet');
      expect(!(await cards(d, taskId)).length && JSON.stringify(await listed(d, taskId)) === before, 'You pressed Not yet, and the card is still there or the task changed.');
      await found(d, taskId, EVIDENCE.toUpperCase());
      expect(!(await cards(d, taskId)).length, 'You answered Not yet, and OpenClaw asked you about the same email again.');
      await found(d, taskId, 'Bank app: the deposit came back on Dec 3');
      expect((await cards(d, taskId)).length === 1, 'OpenClaw found something new after your Not yet, and you were not asked.');
      expect(JSON.stringify(await listed(d, taskId)) === before, 'The task changed while you were only asked about it.');
    },
    async 'you say “I did it” in the chat: done at once, and Sunrise says so with an Undo'(d) {
      const { taskId, before } = await receiptTask(d);
      const { data } = await d.post('/api/tasks/progress', { taskId, did: 'Got the receipt.', stepDone: { hisWords: 'I got it from the office' } });
      expect(data.advanced && !data.asked && !(await listed(d, taskId)), 'You said yourself that you did it, and the task is still open.');
      const { forms, moves = [] } = await sky(d) as { forms: Record<string, { moved?: Move }>; moves?: Move[] };
      const said = [...Object.values(forms).flatMap((form) => (form.moved ? [form.moved] : [])), ...moves].find((move) => move.taskId === taskId);
      expect(said?.undoable && said.proof.includes('I got it from the office'), 'OpenClaw finished a task on your word, and Sunrise does not say so with your words and an Undo.');
      await d.post('/api/tasks/steps/undo', { taskId });
      expect(asBefore(await listed(d, taskId), before), 'After Undo, the task is not open again as it was.');
    },
    async 'finished as of yesterday with a next task: Undo gives back what you added to both since'(d) {
      const { taskId } = await d.post('/api/tasks/add', { task: 'Send the lease form', listType: 'have-to-do', dueDate: d.today(), notesMarkdown: 'Form from the office.' });
      await sky(d);   // today's list is written down, with the task as it is now
      await d.daysPass(1);
      await d.post('/api/tasks/update', { taskId, listType: 'have-to-do', dueDate: d.today(6), notesMarkdown: 'Form from the office.\n\nGate code 4411.' });
      const before = await listed(d, taskId) as Record<string, unknown> & { notesMarkdown: string };
      const { data } = await d.post('/api/tasks/progress', {
        taskId, did: 'Sent the lease form.', stepDone: { at: new Date(Date.parse(`${d.today(-1)}T23:00:00Z`)).toISOString(), hisWords: 'I sent it yesterday' },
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
