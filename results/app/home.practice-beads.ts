import { expect, type AppCheck } from '../kit/checks';
import { workspace } from '../worlds/practice';

// His dailies are LeetCode, TensorTonic and a stretch. On the home page each practice daily has a bead on the sun,
// and pressing it opens that daily's workspace on today's problem of its own track (the title GET /api/<track> picks).

const DAILIES = ['LeetCode problem of the day', 'Start doing TensorTonic like LeetCode', 'Stretch for ten minutes'];
const TRACKS = [
  { track: 'leetcode' as const, bead: '.sr-arcs .bead-open[aria-label*="LeetCode" i]:not([aria-label*="TensorTonic" i])', name: 'LeetCode' },
  { track: 'tensortonic' as const, bead: '.sr-arcs .bead-open[aria-label*="TensorTonic" i]', name: 'TensorTonic' },
];

export default {
  result: 'home.practice-beads',
  ways: {
    async 'LeetCode, TensorTonic and a stretch are his dailies'(d) {
      for (const task of DAILIES) await d.post('/api/tasks/add', { task, listType: 'have-to-do', isDaily: true });
      const s = await d.screen('/');
      await s.see('css=.sr-arcs .bead-open').catch(() => { throw new Error('The sun has no beads for your dailies.'); });
      for (const { track, bead, name } of TRACKS) {
        const { title } = (await workspace(d, track)).pick;
        expect((await s.boxes(bead)).length === 1, `Today’s ${name} problem has no bead on the sun.`);
        const why = await s.unpressable(bead);
        expect(!why, `The ${name} bead on the sun cannot be pressed: ${why}.`);
        await s.press(`css=${bead}`);
        await s.see('css=[role="tab"]:has-text("Today’s problem")').catch(() => {
          throw new Error(`The ${name} bead does not open its workspace on today’s problem.`);
        });
        expect((await s.text('.srw-surface')).includes(title), `The ${name} bead opens a workspace that does not show today’s problem, ${title}.`);
        await s.press('css=.srp.ws .srw-ico[aria-label="Close"]');
      }
    },
  },
} satisfies AppCheck;
