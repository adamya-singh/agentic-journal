import { expect, type AppCheck, type Doors, type Screen, type Size } from '../kit/checks';

// A crowded sky: thirty tasks over the next two weeks, several on the same day, three overdue and four with no
// date. At rest (nothing hovered), at desktop size and on his phone, nothing drawn for a task on the home page's
// sky covers what is drawn for another by more than a pixel or two: neither a task's form (the lead's open card
// included) nor the name beside a task's light.

const TITLES = [
  'Pay the electric bill', 'Finish the robotics lab report', 'Email Professor Chen about the midterm', 'Renew the passport',
  'Book the dentist appointment', 'Send the November rent receipt request', 'Read chapter 7 of Probabilistic Robotics',
  'Prepare the reading group slides', 'Call the bank about the card', 'Submit the HUD take-home', 'Buy a birthday gift for Maya',
  'Review the pull request on the planner', 'Sign up for the climbing gym', 'Fix the bike’s back brake', 'Write the cover letter for Copperline',
];

async function crowdedSky(d: Doors) {
  const add = (task: string, days?: number, listType = 'have-to-do') =>
    d.post('/api/tasks/add', { task, listType, ...(days === undefined ? {} : { dueDate: d.today(days) }) });
  for (const [i, title] of TITLES.entries()) {
    await add(title, i < 3 ? -1 - i : (i % 7) + 1);
    await add(`${title} (part two)`, i < 3 ? 0 : (i % 5) + 8);
  }
  for (const title of ['Learn to make sourdough', 'Sort the winter clothes', 'Try the new ramen place', 'Reorganise the bookshelf']) {
    await add(title, undefined, 'want-to-do');
  }
}

/** The tasks on the sky that cover another, as pairs of their names. */
async function covering(s: Screen): Promise<string[]> {
  await s.page.mouse.move(1, 1);
  await s.settle();
  const pairs = await s.overlaps('.sr-labels .thing:not(.gone), .sr-motes .mote span', 2);
  return pairs.map(([a, b]) => `“${a.text || 'a light'}” and “${b.text || 'a light'}”`);
}

const checkAt = (size: Size) => async (d: Doors) => {
  await crowdedSky(d);
  const s = await d.screen('/', { size });
  await s.see('css=.sr-labels .thing:not(.gone)');
  const shown = (await s.boxes('.sr-labels .thing:not(.gone)')).length;
  // A phone's arches keep the top nine forms (the rest are lights); a desktop has room for many more.
  expect(shown >= (size === 'phone' ? 5 : 10), `Only ${shown} of your 34 tasks are drawn on the sky.`);
  const covered = await covering(s);
  expect(!covered.length, `On the sky ${covered.slice(0, 3).join('; ')} cover each other${covered.length > 3 ? ` (and ${covered.length - 3} more pairs)` : ''}.`);
};

export default {
  result: 'home.no-overlap',
  ways: {
    'thirty-four tasks, at desktop size': checkAt('desktop'),
    'thirty-four tasks, on his phone': checkAt('phone'),
  },
} satisfies AppCheck;
