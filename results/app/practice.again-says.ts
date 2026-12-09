import { expect, type AppCheck, type Doors } from '../kit/checks';
import { day, noon } from '../kit/words';
import { triedBefore } from '../worlds/practice-again';

/** Whether a line he reads names the day `date` (YYYY-MM-DD): as the date, "Dec 4", or "5 days ago". */
const namesDay = (line: string, date: string, daysAgo: number) =>
  line.includes(date) || line.includes(day(noon(date))) || new RegExp(`\\b${daysAgo} days ago\\b`).test(line);

const says = (track: 'leetcode' | 'tensortonic', outcome: 'failed' | 'hint', daysAgo: number, went: RegExp) => async (d: Doors) => {
  const { pick, triedOn } = await triedBefore(d, track, outcome, daysAgo);
  expect(namesDay(pick.why, triedOn, daysAgo), `A problem you are doing again does not say when you tried it: "${pick.why}".`);
  expect(went.test(pick.why), `A problem you are doing again does not say how it went last time: "${pick.why}".`);
};

export default {
  result: 'practice.again-says',
  ways: {
    'he could not solve a LeetCode problem five days ago': says('leetcode', 'failed', 5, /could ?n[o']t solve|did ?n[o']t solve|failed|not solved|unsolved/i),
    'he needed a hint on a TensorTonic problem eight days ago': says('tensortonic', 'hint', 8, /\bhint/i),
  },
} satisfies AppCheck;
