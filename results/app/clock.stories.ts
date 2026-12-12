import * as zlib from 'zlib';
import { expect, type AppCheck, type Screen } from '../kit/checks';

// The phone clock with a story OpenClaw wrote for it: the agent sets one story with a picture of its own (a local
// file, as the clock-stories CLI takes it), he opens the home page on his phone and presses Clock, and the story's
// headline is there with its picture drawn (Clock is in the menu on a phone). Once the agent retires the story, opening the clock again shows the
// plain clock and no story.

const HEADLINE = 'This robot arm is now fully CNC machined aluminium';
const ALT = 'A machined aluminium robot arm on a workbench';
const DIALOG = '[role="dialog"][aria-label="Eastern Time clock"]';

/** A small PNG picture of one colour, `w` × `h`: what the agent saves from a post. */
function png(w: number, h: number, [r, g, b]: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

const CLOCK = 'button[aria-haspopup="dialog"]:has-text("Clock")';

/** Presses Clock (on a phone it is in the menu) and waits for the clock to have read its stories. */
async function openClock(s: Screen) {
  if (!(await s.page.locator(CLOCK).filter({ visible: true }).count())) await s.press('css=button[aria-label="Menu"]');
  await s.press(`css=${CLOCK}`);
  await s.see(`css=${DIALOG}`);
  await s.settle();
}

/** What the open clock shows: the story headlines on it, its pictures that were drawn, and whether it is the plain face. */
function onClock(s: Screen) {
  return s.page.evaluate((dialog) => {
    const root = document.querySelector(dialog);
    const shown = (el: Element) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    return {
      headlines: [...(root?.querySelectorAll('h2') ?? [])].filter(shown).map((h) => h.textContent?.trim() ?? ''),
      pictures: [...(root?.querySelectorAll('img') ?? [])]
        .filter((img) => shown(img) && (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)
        .map((img) => img.getAttribute('alt') ?? ''),
      plain: !!root && /Eastern Time ·/.test(root.textContent ?? '') && !root.querySelector('[data-story]'),
    };
  }, DIALOG);
}

export default {
  result: 'clock.stories',
  ways: {
    async 'the agent writes a story with a picture, then retires it'(d) {
      const picture = await d.homeFile('clock-pictures/arm.png', png(240, 160, [120, 128, 140]));
      const file = await d.agentFile('clock-stories.json', JSON.stringify([{
        id: 'cnc-arm', kind: 'story', label: 'ROBOTICS DESK', topic: 'BUILD LOG', headline: HEADLINE,
        dek: '6061 throughout. Each joint runs its own low-gain spring toward an anchor angle.',
        image: picture, imageAlt: ALT, source: { name: '@jedhoo', note: 'you saved this' },
      }]));
      await d.journal('clock-stories.ts', 'set', '--file', file);

      const s = await d.screen('/', { size: 'phone' });
      await openClock(s);
      // The picture has a moment to arrive after the story is drawn.
      await s.page.waitForFunction((dialog) => [...document.querySelectorAll(`${dialog} img`)]
        .some((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0), DIALOG, { timeout: 5000 })
        .catch(() => undefined);
      const withStory = await onClock(s);
      if (!withStory.headlines.includes(HEADLINE) || !withStory.pictures.includes(ALT)) await s.shot('clock-with-story');
      expect(withStory.headlines.includes(HEADLINE), 'The phone clock does not show the story OpenClaw wrote for it.');
      expect(withStory.pictures.includes(ALT), 'The phone clock shows the story without its picture.');

      await d.journal('clock-stories.ts', 'retire', '--id', 'cnc-arm');
      await s.key('Escape');
      await openClock(s);
      const without = await onClock(s);
      if (without.headlines.length || !without.plain) await s.shot('clock-after-retire');
      expect(!without.headlines.includes(HEADLINE), 'The phone clock still shows a story OpenClaw took back.');
      expect(without.plain, 'With no stories the phone clock does not show the plain clock.');
    },
  },
} satisfies AppCheck;
