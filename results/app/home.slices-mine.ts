import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { sky } from '../worlds/home';

const farSide = (d: Doors, ...args: string[]) => d.journal('far-side.ts', ...args).then(() => true, () => false);
const career = async (d: Doors) => ((await sky(d)).far.slices as { key: string; name: string }[]).find((s) => s.key === 'career')?.name;
const ASK = ['--key', 'career', '--name', 'Job Hunt', '--about', 'Applications and interviews.', '--why', 'Twelve of your far-side tasks are applications.'];

export default {
  result: 'home.slices-mine',
  on: ['FAR_SLICE_NOTIFY'],
  clock: '12:00',
  ways: {
    async 'the agent wants his Career slice to become Job Hunt'(d) {
      const hour = d.now().getHours();
      if (hour < 8 || hour >= 23) throw new SetupFailed('the Journal sends these messages only from 08:00 to 23:00');
      expect(!(await farSide(d, 'set-slice', '--key', 'career', '--name', 'Job Hunt', '--about', 'Applications.')), 'The agent renamed one of your far-side slices.');
      await farSide(d, 'request-slice', ...ASK);
      await farSide(d, 'request-slice', ...ASK);
      await d.fiveMinutesPass();
      await d.fiveMinutesPass();
      const asked = (await d.sent()).filter((s) => s.via === 'telegram').map((s) => s.args[1]);
      expect(asked.length === 1 && asked[0].includes('Twelve of your far-side tasks are applications.'), 'The agent did not ask you once, with its reason, about renaming your slice.');
      expect(await career(d) === 'Career', 'Your slice was renamed before you decided.');
      await d.post('/api/tasks/far/slice-request', { id: (await sky(d)).far.request.id, accept: true });
      expect(await career(d) === 'Job Hunt', 'You accepted the new name, and your slice did not take it.');
    },
  },
} satisfies AppCheck;
