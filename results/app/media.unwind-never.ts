import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { curatorAdds, video } from '../worlds/media';
import { addsNever, inUnwind } from '../worlds/media-never';

/** A made-up prank channel's clip, judged fun for Unwind, and a sketch clip beside it. */
const PRANK = video('prankwv0001', 'Prankwave', 0.8, 'taste');
const SKETCH = video('sketchy0001', 'Sketch Hour', 0.8, 'taste');
const REACTION = { ...video('reactor0001', 'Couch Cast', 0.8, 'taste'), title: 'Couch Cast: reaction to the finale' };
const NO_PRANKS = { name: 'Prank channels', channels: ['prankwave'], keywords: [], on: true };
const NO_REACTIONS = { name: 'Reaction videos', channels: [], keywords: ['reaction'], on: true };

const shows = async (d: Doors, id: string) => (await inUnwind(d)).some((x) => x.includes(id));

async function notShown(d: Doors, id: string) {
  expect(await shows(d, SKETCH.id), 'Unwind does not show a clip that no Never rule names.');
  expect(!(await shows(d, id)), 'Unwind shows a clip your taste card’s Never list names.');
}

export default {
  result: 'media.unwind-never',
  ways: {
    async 'he adds a Never rule for a channel whose clip is already in Unwind'(d) {
      await curatorAdds(d, [PRANK, SKETCH]);
      if (!(await shows(d, PRANK.id))) throw new SetupFailed('setup failed: the prank clip never showed in Unwind');
      await addsNever(d, NO_PRANKS);
      await notShown(d, PRANK.id);
    },
    async 'the curator adds a clip from a channel on his Never list'(d) {
      await addsNever(d, NO_PRANKS);
      await curatorAdds(d, [PRANK, SKETCH]);
      await notShown(d, PRANK.id);
    },
    async 'the curator adds a clip whose title has a word on his Never list'(d) {
      await addsNever(d, NO_REACTIONS);
      await curatorAdds(d, [REACTION, SKETCH]);
      await notShown(d, REACTION.id);
    },
  },
} satisfies AppCheck;
