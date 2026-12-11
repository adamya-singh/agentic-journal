import { expect, type AppCheck, type Doors } from '../kit/checks';
import { journalCli } from '../worlds/asks';
import { proposal } from '../worlds/omi';

// A thought he captured by voice that the capture pass kept out of his Current list, resolved through the skill's CLI
// with the reason his compass gave. When he opens it from the home page (/?task=<id>), its brief says why, in
// those words, readable at his phone's size in the dark theme too; once he puts it in Current himself, it no longer
// says it was kept out. (The Agent check of the same result, capture-prioritize, has the real pass give the reason.)

const TEXT = 'Rebuild the pendulum rig motor mount';
const REASON = 'not now per compass: Robotics side projects: the pendulum rig and the cart-pole.';
const LINE = `Kept out of Current: ${REASON}`;

/** The pendulum rig capture, kept out of Current by the capture pass with his compass's reason; its id. */
async function keptOut(d: Doors): Promise<string> {
  const segment = await d.recording({ date: d.today(), start: '12:10', minutes: 1, text: 'I should rebuild the motor mount on the pendulum rig sometime.' });
  const file = await proposal(d, 'capture-pendulum', [], [{ text: TEXT, listType: 'have-to-do', date: d.today(), sourceSegmentIds: [segment], confidence: 0.9 }]);
  await journalCli(d, 'apply-omi-journal-proposal', '--proposal-file', file);
  const { requests } = (await d.cliOnce('agentic-journal', 'tools.py', 'get-capture-priority-requests')).data as { requests: { taskId: string; date: string }[] };
  const request = requests[0];
  if (requests.length !== 1 || !request) throw new Error(`get-capture-priority-requests: ${requests.length} captures wait, not 1`);
  await d.cliOnce('agentic-journal', 'tools.py', 'resolve-capture-priority', '--task-id', request.taskId, '--date', request.date,
    '--status', 'skipped', '--reason', REASON, '--apply');
  return request.taskId;
}

export default {
  result: 'home.capture-kept-out',
  ways: {
    async 'he opens the capture from the home page'(d) {
      const s = await d.screen(`/?task=${await keptOut(d)}`);
      await s.press('Brief');
      await s.see(LINE).catch(() => expect(false, 'The pendulum rig capture was kept out of your Current list, but its brief does not say why.'));
    },
    async 'on his phone, in the dark theme'(d) {
      const s = await d.screen(`/?task=${await keptOut(d)}&tab=brief`, { size: 'phone', theme: 'dark' });
      await s.see(LINE).catch(() => expect(false, 'On your phone the pendulum rig capture’s workspace does not say why it was kept out of Current.'));
      const faint = await s.faint(3, '.srp-say');
      expect(!faint.some((f) => f.text.includes('Kept out')), 'In the dark theme, why the capture was kept out of Current is too faint to read.');
      expect((await s.sideways()).by === 0, 'Why the capture was kept out of Current pushes the page wider than your phone.');
    },
    async 'he put it in Current himself'(d) {
      const taskId = await keptOut(d);
      await d.post('/api/tasks/current/add', { taskId, listType: 'have-to-do' });
      const s = await d.screen(`/?task=${taskId}`);
      await s.press('Brief');
      await s.see('css=.srp-say');
      await s.settle();
      expect(!(await s.text()).includes('Kept out of Current'), 'The capture is in your Current list now, but its brief still says it was kept out.');
    },
  },
} satisfies AppCheck;
