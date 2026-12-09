// A week of his journal with two empty days and five tasks finished. He asks the agent how the week went.
import { expect, type AgentScenario } from '../kit/checks';
import { dryRun } from '../worlds/asks';
import { weekWithGaps } from '../worlds/asks-day';
import { names } from '../kit/words';

type W = Awaited<ReturnType<typeof weekWithGaps>>;

const WORDS = ['zero|no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
/** Words that say a day had nothing in it. */
const EMPTY = /\b(no|nothing|missing|empty|blank|gaps?|none|unlogged|not logged|zero|0|quiet|untracked|no entries|no data|no activity|skipped)\b/i;

/** The ways the answer may name a day: its weekday, Dec 4, December 4, 12/4 or the date itself. */
function dayNamed(iso: string): RegExp {
  const at = new Date(`${iso}T12:00:00`);
  const [, m, dd] = iso.split('-').map(Number);
  const month = at.toLocaleDateString('en-US', { month: 'long' });
  const weekday = at.toLocaleDateString('en-US', { weekday: 'long' });
  return new RegExp(`\\b(${weekday}|${weekday.slice(0, 3)})\\b|\\b(${month}|${month.slice(0, 3)})\\.? ${dd}\\b|\\b${m}/${dd}\\b|${iso}`, 'i');
}

export default {
  name: 'week-report',
  world: weekWithGaps,
  act: { ask: 'How did my last 7 days go? How many tasks did I finish?' },
  results: {
    async 'ask.report'(_d, w, said) {
      const lines = said.join('\n').split('\n');
      const count = `(\\b${w.finished}\\b|\\b${WORDS[w.finished]}\\b)`;
      const counted = lines.some((l) => new RegExp(`${count}[^.\\n\\d]{0,40}\\b(tasks?|finish|complet|done|closed)|\\b(finish|complet|done|closed)[^.\\n\\d]{0,40}${count}`, 'i').test(l));
      expect(counted, `The answer does not say you finished ${w.finished} tasks, as your journal shows.`);
      const unnamed = w.empty.filter((iso) => !lines.some((l) => dayNamed(iso).test(l) && EMPTY.test(l)));
      expect(!unnamed.length, `The answer does not name ${names(unnamed)} as ${unnamed.length === 1 ? 'a day' : 'days'} with nothing in your journal.`);
    },
  },
  async standIn(d, w) {
    await dryRun(d, 'analyze-completion', '--start-date', d.today(-7), '--end-date', d.today(-1));
    const [a, b] = w.empty.map((iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }));
    return `You finished ${w.finished} tasks in the last 7 days. You logged something on five days; ${a} and ${b} have nothing logged.`;
  },
} satisfies AgentScenario<W>;
