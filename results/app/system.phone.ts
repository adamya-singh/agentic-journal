import { expect, type AppCheck, type Doors, type Screen } from '../kit/checks';
import { livedIn, PAGES } from '../worlds/screen';

// At an iPhone 15's size (393 × 659, touch), as Chrome draws it: every page in PAGES (results/worlds/screen.ts) fits
// the width with no sideways scroll, and the close button of each thing that opens over a page (the task workspace,
// the menu, Bugs & Features, a job's application window, Media's side panel) is on the screen, uncovered, and closes it.

/** The pages among `pages` wider than the phone's screen, each with what reaches past its edge. */
async function tooWide(d: Doors, pages: string[]): Promise<string[]> {
  const wide: string[] = [];
  for (const page of pages) {
    const s = await d.screen(page, { size: 'phone' });
    const { by, past } = await s.sideways();
    if (by > 1) wide.push(`${page} is ${by} px wider than the screen (${past.slice(0, 2).map((p) => `“${p.text}”`).join(', ')})`);
  }
  return wide;
}

/** Something that opens over a page: how it opens, its close button, and what is gone once it closed. */
type Opener = { what: string; page: (w: Awaited<ReturnType<typeof livedIn>>) => string; open?: (s: Screen) => Promise<void>; close: string; gone: string };

const OPENERS: Opener[] = [
  { what: 'the task workspace', page: (w) => `/?task=${w.taskId}`, close: '[aria-label="Close the task, back to Sunrise"]', gone: '.srw-back' },
  { what: 'the menu', page: () => '/jobs', open: (s) => s.press('css=button[aria-label="Menu"]'), close: '[role="dialog"][aria-label="Menu"] button[aria-label="Close menu"]', gone: '[role="dialog"][aria-label="Menu"]' },
  { what: 'Bugs & Features', page: () => '/jobs', open: (s) => s.press('css=button.bf-hbtn'), close: '[aria-label="Close (Esc)"]', gone: '[aria-label="Close (Esc)"]' },
  { what: 'a job’s application window', page: (w) => `/jobs?application=${w.jobId}`, close: '[aria-label="Close application"]', gone: '[aria-label="Close application"]' },
  { what: 'Media’s side panel', page: () => '/media', open: (s) => s.press('How it is tuned'), close: '[role="dialog"] [aria-label="Close"]', gone: '[role="dialog"] [aria-label="Close"]' },
];

export default {
  result: 'system.phone',
  ways: {
    async 'the pages he uses most, first half'(d) {
      await livedIn(d);
      const wide = await tooWide(d, PAGES.slice(0, 7));
      expect(!wide.length, `On your phone ${wide.join('; ')}.`);
    },
    async 'the pages he uses most, second half'(d) {
      await livedIn(d);
      const wide = await tooWide(d, PAGES.slice(7));
      expect(!wide.length, `On your phone ${wide.join('; ')}.`);
    },
    async 'the close buttons of what opens over a page'(d) {
      const w = await livedIn(d);
      const broken: string[] = [];
      for (const opener of OPENERS) {
        const s = await d.screen(opener.page(w), { size: 'phone' });
        await opener.open?.(s);
        await s.see(`css=${opener.close}`).catch(() => undefined);
        const why = await s.unpressable(opener.close);
        if (why) {
          broken.push(`the close button of ${opener.what} cannot be pressed: ${why}`);
          continue;
        }
        await s.press(`css=${opener.close}`);
        // What closes may slide away first: it has two seconds to be gone.
        const gone = await s.page.waitForFunction((sel) => ![...document.querySelectorAll(sel)].some((el) => el.getBoundingClientRect().width > 0),
          opener.gone, { timeout: 2000 }).then(() => true, () => false);
        if (!gone) {
          await s.shot(`phone-${opener.what.replace(/\W+/g, '-')}`);
          broken.push(`pressing close does not close ${opener.what}`);
        }
      }
      expect(!broken.length, `On your phone ${broken.join('; ')}.`);
    },
  },
} satisfies AppCheck;
