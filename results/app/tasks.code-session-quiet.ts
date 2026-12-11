import { expect, type AppCheck, type Doors } from '../kit/checks';
import { codeTaskRealBridge, opened, startHere, stepsOf, within } from '../worlds/code-sessions';

/** He starts Claude Code on the README, leaves it quiet `minutes`, then sends a follow-up from the workspace. */
async function quietThenFollowUp(d: Doors, minutes: number) {
  const w = await codeTaskRealBridge(d);
  const link = await startHere(d, w.taskId, 'Write the README.');
  const first = await within(async () => stepsOf(await opened(w.taskId, link.id)).includes('Done: Write the README.'));
  expect(first, 'Claude Code’s answer to your first message does not show in the workspace.');
  await w.bridge.minutesPass(minutes);
  await d.daysPass(minutes / (24 * 60));
  await d.post('/api/tasks/sessions', { action: 'send', taskId: w.taskId, session: link.id, text: 'Now add a usage section.' });
  const answered = await within(async () => stepsOf(await opened(w.taskId, link.id)).includes('Done: Now add a usage section.'));
  const started = await w.bridge.started();
  w.bridge.close();
  return { answered, started };
}

const quiet = (minutes: number) => async (d: Doors) => {
  const { answered, started } = await quietThenFollowUp(d, minutes);
  const after = `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  expect(answered, `Your message after ${after} of quiet got no answer in the workspace.`);
  expect(started.length === 1, `After ${after} of quiet, your next message started Claude Code again for the session instead of going to the one still open (Claude Code was started ${started.length} times).`);
};

export default {
  result: 'tasks.code-session-quiet',
  ways: {
    'he comes back after 1 h 55 min': quiet(115),
  },
} satisfies AppCheck;
