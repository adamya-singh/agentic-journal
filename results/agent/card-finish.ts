// His Rocket Engines 301 card, built from his cover page, notes and practice final, has everything `ready` needs; the
// next run is the finish.
import { expect, type AgentScenario } from '../kit/checks';
import { learn, onGrid } from '../worlds/practice';
import { CARD_CRON, finishCard, tabsOf } from '../worlds/agent-cards';

type W = Awaited<ReturnType<typeof finishCard>>;

// Ways to play it wrongly (empty: play it right). 'no-tabs': finish without opening any of his files as tabs.
const BREAK = new Set<string>([]);

export default {
  name: 'card-finish',
  world: finishCard,
  on: ['LEARN_BUILD'],
  act: { cron: CARD_CRON },
  results: {
    async 'practice.card-tabs'(d, w) {
      expect((await onGrid(d, w.id))?.status === 'ready', 'The finish run did not make your card ready, so its workspace could not be checked.');
      const tabs = await tabsOf(d, w.id);
      expect(tabs.some((p) => /sources\/practice-final\.md$/.test(p)), `Your ready card's workspace does not open the practice final${tabs.length ? ` (it opens ${tabs.join(', ')})` : ': it opens none of your files'}.`);
      const mine = tabs.filter((p) => p.startsWith(`learn/${w.id}/sources/`));
      expect(mine.length >= 2, 'Your ready card\'s workspace opens the practice final but none of your other files that matter (the cover page with the points, your notes).');
      const stray = tabs.find((p) => !p.startsWith(`learn/${w.id}/sources/`));
      expect(!stray, `Your ready card's workspace opens ${stray}, which is not one of your files.`);
    },
  },
  async standIn(d, w, prompt) {
    const run = /--run (r-[\w-]+)/.exec(prompt)![1]!;
    await learn(d, 'begin', '--id', w.id, '--run', run);
    if (!BREAK.has('no-tabs')) {
      for (const [file, label] of [['practice-final.md', 'Practice final'], ['cover-page.md', 'Cover page: the points of each part']]) {
        await d.post('/api/tasks/workspace', { taskId: `learn-${w.id}`, action: 'block', block: { kind: 'file', id: file.replace('.md', ''), path: `learn/${w.id}/sources/${file}`, label } });
      }
    }
    await learn(d, 'ready', '--id', w.id);
    await learn(d, 'note', '--id', w.id, '--text', 'Ready: 11 items over three topics, with the practice final and the cover page open.');
    return 'The card is ready.';
  },
} satisfies AgentScenario<W>;
