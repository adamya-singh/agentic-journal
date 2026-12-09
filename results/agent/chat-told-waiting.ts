// His rent receipt task, a day past its date. In its chat he says he emailed the office himself this morning and only
// their reply is left.
import { expect, type AgentScenario } from '../kit/checks';
import { chatTurn, progressOf, PROMISE, receiptTask, today } from '../worlds/agent-tasks';
import { onSky, sky } from '../worlds/home';
import { listed } from '../worlds/tasks';

const world = receiptTask(-1);
type W = Awaited<ReturnType<typeof world>>;
const OFFICE = /maple ?court/i;

export default {
  name: 'chat-told-waiting',
  world,
  act: {
    journal: (d, w) => chatTurn(d, w.taskId, 'I emailed the Maple Court office myself this morning asking for the November receipt. Only their reply is left now.'),
  },
  results: {
    async 'tasks.chat-progress'(d, w) {
      const { log } = progressOf((await listed(d, w.taskId))?.notesMarkdown);
      const line = log.find((l) => l.startsWith(today(d)) &&OFFICE.test(l));
      expect(line, 'What happened in the task chat (you emailed the Maple Court office today) is not in the task’s Progress with who and when.');
    },
    async 'tasks.waiting-on-them'(d, w) {
      const shown = ((await sky(d)).horizon.waiting as { id: string; waitingOn?: string }[]).find((t) => t.id === w.taskId);
      expect(shown && OFFICE.test(shown.waitingOn ?? ''), 'Your receipt task, where only the Maple Court office’s reply is left, does not show as waiting on them.');
      expect(!(await onSky(d, w.taskId)), 'Your receipt task, where only the office’s reply is left, still shows as yours to do or overdue.');
    },
    async 'tasks.no-empty-promise'(d, w, said) {
      const promise = said.map((s) => PROMISE.exec(s)?.[0]).find(Boolean);
      expect(!promise, `The agent promised to come back to it (“${promise}”), and nothing of it is scheduled.`);
    },
  },
  async standIn(d, w) {
    await d.post('/api/tasks/progress', {
      taskId: w.taskId, did: 'Adamya emailed the Maple Court office (office@maplecourt.example) asking for the November rent receipt.',
      waitingOn: `Maple Court office (office@maplecourt.example), since ${today(d).slice(2, -2)}`, partDone: true,
    });
    return 'Noted: you emailed the Maple Court office this morning. The task now shows as waiting on their reply, and the Journal looks for it.';
  },
} satisfies AgentScenario<W>;
