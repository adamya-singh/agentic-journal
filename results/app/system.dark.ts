import { expect, type AppCheck, type Doors } from '../kit/checks';
import { livedIn, PAGES } from '../worlds/screen';

// In the dark theme, at desktop size, on every page in PAGES (results/worlds/screen.ts) and in the task workspace:
// every piece of visible text stands out from what is behind it by a contrast ratio of at least FLOOR (WCAG's
// ratio; 1 is none, 21 is black on white), measured on the pixels Chrome draws. Text over a picture or a gradient
// is not measured, nor text that is disabled or hidden from screen readers. A page with faint text leaves a picture
// of itself in the way's kept folder.

/** 3:1, what WCAG asks of large text and of the parts of a control he must see. Body text is held to the same. */
const FLOOR = 3;

async function faintOn(d: Doors, pages: string[]): Promise<string[]> {
  const faint: string[] = [];
  for (const page of pages) {
    const s = await d.screen(page, { theme: 'dark' });
    const found = await s.faint(FLOOR);
    if (found.length) {
      await s.shot(`dark${page.replace(/\W+/g, '-')}`);
      const worst = [...found].sort((a, b) => a.ratio - b.ratio).slice(0, 2)
        .map((f) => `“${f.text}” (${f.ratio}:1, ${f.color} on ${f.background}, in ${f.where})`);
      faint.push(`on ${page}, ${found.length} piece${found.length === 1 ? '' : 's'} of text, the faintest ${worst.join(' and ')}`);
    }
  }
  return faint;
}

const check = (pages: (w: Awaited<ReturnType<typeof livedIn>>) => string[]) => async (d: Doors) => {
  const w = await livedIn(d);
  const faint = await faintOn(d, pages(w));
  expect(!faint.length, `In the dark theme text is too faint to read: ${faint.join('; ')}.`);
};

export default {
  result: 'system.dark',
  ways: {
    'the pages he uses most, first half': check(() => PAGES.slice(0, 7)),
    'the pages he uses most, second half, and a task workspace': check((w) => [...PAGES.slice(7), `/?task=${w.taskId}`]),
  },
} satisfies AppCheck;
