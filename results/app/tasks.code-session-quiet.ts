import { expect, type AppCheck } from '../kit/checks';
import { codeTaskRealBridge, opened, startHere, stepsOf, within } from '../worlds/code-sessions';

// Reopening is the Claude bridge starting Claude Code again for the session (resuming it from its transcript) because
// it let the quiet one go: the real bridge runs, and its clock and the Journal's move by the quiet.

const QUIET_MINUTES = 115;

export default {
  result: 'tasks.code-session-quiet',
  ways: {
    async 'he comes back after 1 h 55 min and sends a follow-up'(d) {
      const w = await codeTaskRealBridge(d);
      const link = await startHere(d, w.taskId, 'Write the README.');
      const first = await within(async () => stepsOf(await opened(w.taskId, link.id)).includes('Done: Write the README.'));
      expect(first, 'Claude Code’s answer to your first message does not show in the workspace.');
      await w.bridge.minutesPass(QUIET_MINUTES);
      await d.daysPass(QUIET_MINUTES / (24 * 60));
      await d.post('/api/tasks/sessions', { action: 'send', taskId: w.taskId, session: link.id, text: 'Now add a usage section.' });
      const answered = await within(async () => stepsOf(await opened(w.taskId, link.id)).includes('Done: Now add a usage section.'));
      const started = await w.bridge.started();
      w.bridge.close();
      expect(answered, 'Your message after 1 h 55 min of quiet got no answer in the workspace.');
      expect(started.length === 1, `After 1 h 55 min of quiet, your next message started Claude Code again for the session instead of going to the one still open (Claude Code was started ${started.length} times).`);
    },
  },
} satisfies AppCheck;
