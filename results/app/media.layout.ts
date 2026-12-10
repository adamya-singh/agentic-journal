import { expect, type AppCheck, type Doors, type Size } from '../kit/checks';
import { curatorAdds, video } from '../worlds/media';

// Media (/media) on each of its three tabs, Pretrain, Unwind and Library, and with its "How it is tuned" side panel
// open, at desktop size and on his phone: no two pieces of text are drawn over each other, and no two of its
// buttons, links or fields cover each other.

const TABS = ['pretrain', 'unwind', 'library'];
const CONTROLS = 'button, a[href], input, select, textarea, [role="button"], [role="tab"]';

async function feed(d: Doors) {
  await curatorAdds(d, [
    video('grimwood001', 'Grimwood Talks', 0.7), video('larkspur001', 'Larkspur Notes on Reinforcement Learning from Human Feedback', 0.65),
    video('thornfld001', 'Thornfield Lab', 0.6), video('grimwood009', 'Grimwood Talks', 0.6, 'taste'),
    video('pelican002', 'Pelican Street Sketch Comedy', 0.55, 'taste'),
  ]);
}

const checkAt = (size: Size) => async (d: Doors) => {
  await feed(d);
  const broken: string[] = [];
  /** Within `root`: what is under an open panel is not looked at, as it is meant to be covered. */
  const look = async (where: string, s: Awaited<ReturnType<Doors['screen']>>, root = 'body') => {
    const words = await s.textOverlaps(root);
    const controls = await s.overlaps(CONTROLS.split(', ').map((c) => `${root} ${c}`).join(', '), 2);
    const pairs = new Set([...words, ...controls].map(([a, b]) => `${where}, “${a.text}” and “${b.text}” overlap`));
    broken.push(...[...pairs].slice(0, 3));
  };
  for (const tab of TABS) {
    const s = await d.screen(`/media?tab=${tab}`, { size });
    await look(`on ${tab[0].toUpperCase()}${tab.slice(1)}`, s);
    if (tab === 'pretrain') {
      await s.press('How it is tuned');
      await look('with How it is tuned open', s, '[role="dialog"]');
    }
  }
  expect(!broken.length, `On Media ${broken.join('; ')}.`);
};

export default {
  result: 'media.layout',
  ways: {
    'at desktop size': checkAt('desktop'),
    'on his phone': checkAt('phone'),
  },
} satisfies AppCheck;
