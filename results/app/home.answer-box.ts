import { expect, type AppCheck } from '../kit/checks';
import { codeTask, opened, startHere, within } from '../worlds/code-sessions';

export default {
  result: 'home.answer-box',
  ways: {
    async 'Claude Code asks which licence, he answers'(d) {
      const w = await codeTask(d);
      const link = await startHere(d, w.taskId, 'Ask me which licence to use, then write the README.');
      let asked: { id: string } | undefined;
      await within(async () => (asked = (await opened(w.taskId, link.id)).approvals[0]));
      expect(asked, 'Claude Code’s question never reached the workspace.');
      const answer = (picked: string[]) => d.post('/api/tasks/sessions', { action: 'answer', taskId: w.taskId, session: link.id, approvalId: asked!.id, answers: { licence: { picked } } })
        .then(() => '', (error: Error) => error.message);
      const why = await answer(['GPL-3.0']);
      expect(/answered 4\d\d \((?!no JSON).+\)/.test(why), 'An answer that is not one of its choices was not refused with a reason.');
      expect(w.claude!.sessions[0].heard.length === 1, 'Claude Code heard an answer that was refused.');
      expect(!(await answer(['MIT'])), 'Your answer MIT was refused.');
      expect(w.claude!.sessions[0].heard.at(-1) === 'MIT', 'Claude Code did not hear your answer MIT.');
    },
  },
} satisfies AppCheck;
