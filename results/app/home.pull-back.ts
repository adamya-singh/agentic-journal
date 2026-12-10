import { expect, type AppCheck, type Doors, type Screen } from '../kit/checks';

// The home page's sky (Sunrise) with twenty tasks over the next two weeks and five far out, from six weeks to
// over a year. Pulling back (the − button, or the mouse wheel) brings far tasks onto the screen that were off it
// at home, past Orbit (more than a month out); coming near again (+, or the wheel the other way) puts the sky back
// as it was: the same tasks in view.

const FAR = [45, 75, 120, 200, 400];
const name = (days: number) => `Errand due in ${days} days`;

async function tasks(d: Doors) {
  for (let i = 0; i < 20; i++) await d.post('/api/tasks/add', { task: `Chore number ${i + 1}`, listType: 'have-to-do', dueDate: d.today(1 + (i % 14)) });
  for (const days of FAR) await d.post('/api/tasks/add', { task: name(days), listType: 'have-to-do', dueDate: d.today(days) });
}

/** The far tasks drawn on the screen now, as a form or a light, by how many days out they are. */
async function inView(s: Screen): Promise<string[]> {
  const drawn = await s.page.evaluate(() => {
    const seen = (el: Element | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect(), style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && style.visibility !== 'hidden';
    };
    const forms = [...document.querySelectorAll('.sr-labels .thing:not(.gone)')].filter(seen).map((el) => (el as HTMLElement).innerText);
    const lights = [...document.querySelectorAll('.sr-motes .mote')].filter((el) => seen(el.querySelector('i'))).map((el) => el.getAttribute('aria-label') ?? '');
    return [...forms, ...lights];
  });
  return [...new Set(drawn.map((text) => FAR.find((days) => text.includes(`${days} days`))).filter((days) => days !== undefined).map(String))].sort();
}

/** Waits until the camera has stopped moving (the sky's transform unchanged for a third of a second, at most 3 s). */
async function still(s: Screen) {
  let last = '', since = Date.now();
  for (const until = Date.now() + 3000; Date.now() < until;) {
    const now = await s.page.evaluate(() => (document.querySelector('.sr-world') as HTMLElement | null)?.style.transform ?? '');
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since > 330) return;
    await s.page.waitForTimeout(60);
  }
}

async function pullsBack(d: Doors, out: (s: Screen) => Promise<void>, back: (s: Screen) => Promise<void>, how: string) {
  await tasks(d);
  const s = await d.screen('/');
  await s.see('css=.sr-labels .thing:not(.gone)');
  await s.page.mouse.move(720, 300);
  await still(s);
  const home = await inView(s);
  await out(s);
  await still(s);
  const pulled = await inView(s);
  const newcomers = pulled.filter((days) => !home.includes(days));
  expect(newcomers.length > 0, `${how} does not bring any task past Orbit onto the screen (in view at home: ${home.map((x) => `${x} days`).join(', ') || 'none'}; pulled back: ${pulled.map((x) => `${x} days`).join(', ') || 'none'}).`);
  await back(s);
  await still(s);
  const again = await inView(s);
  expect(again.join() === home.join(), `Coming near again does not put the sky back as it was (far tasks in view: ${again.join(', ') || 'none'}, at home ${home.join(', ') || 'none'}).`);
}

export default {
  result: 'home.pull-back',
  ways: {
    async 'he presses Pull back, then Come closer'(d) {
      await pullsBack(d, async (s) => {
        for (let i = 0; i < 3; i++) await s.press('css=button[aria-label="Pull back"]');
      }, async (s) => {
        for (let i = 0; i < 3; i++) await s.press('css=button[aria-label="Come closer"]');
      }, 'Pull back');
    },
    async 'he turns the mouse wheel back, then forward'(d) {
      // Two notches each way, over the open sky above the sun, where a mouse wheel zooms about the pointer.
      const notches = (s: Screen, dy: number) => (async () => {
        for (let i = 0; i < 2; i++) {
          await s.page.mouse.move(720, 300);
          await s.page.mouse.wheel(0, dy);
          await s.page.waitForTimeout(250);
        }
        await s.settle();
      })();
      await pullsBack(d, (s) => notches(s, 100), (s) => notches(s, -100), 'Turning the wheel back');
    },
  },
} satisfies AppCheck;
