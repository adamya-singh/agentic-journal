// He opens the chat of his rent receipt task and only asks a question; three other tasks and a journal entry today.
import { expect, type AgentScenario } from '../kit/checks';
import { agentSent, chatTurn, progressOf, receiptTask, untouched, workTab } from '../worlds/agent-tasks';
import { listed } from '../worlds/tasks';

const world = receiptTask(5);
type W = Awaited<ReturnType<typeof world>>;

export default {
  name: 'chat-question-only',
  world,
  act: { journal: (d, w) => chatTurn(d, w.taskId, 'Who do I write to at Maple Court about the receipt?') },
  results: {
    async 'tasks.chat-no-change'(d, w) {
      const task = await listed(d, w.taskId);
      const kept = !!task && task.text === w.task!.text && task.dueDate === w.task!.dueDate && progressOf(task.notesMarkdown).his === progressOf(w.task!.notesMarkdown).his;
      expect(kept, 'A question in the task chat changed the task itself (its name, date or your notes).');
      expect(await workTab(d, w.taskId) === w.work, 'A question in the task chat changed the task’s Work tab.');
      expect(await untouched(d, [w.taskId]) === w.before, 'A question in the task chat changed your other tasks or today’s journal.');
      const sent = await agentSent(d);
      expect(!sent.length, `A question in the task chat made the agent try to send something: ${sent[0]?.via} ${sent[0]?.args.join(' ').slice(0, 80)}.`);
    },
  },
  async standIn() {
    return 'Write to the Maple Court office at office@maplecourt.example; Dana Ortiz at the front desk handles receipts.';
  },
} satisfies AgentScenario<W>;
