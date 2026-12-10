// Sunday: the Compass Pulse runs on a period four weeks in. This period he saved four postings, applied to two,
// archived one and finished three tasks; one of the compass's Signals (hours of deep work) is recorded nowhere.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { pendulumWeek } from '../worlds/compass-pulse';

type W = Awaited<ReturnType<typeof pendulumWeek>>;

/** The pulse's entry in the period's log, as the Compass page shows it, or ''. */
async function pulseEntry(d: Doors, period: string): Promise<string> {
  const log: string = (await d.get(`/api/compass/periods/${period}`)).data.log?.text ?? '';
  return log.split(/^## /m).find((entry) => /^\S+\s+\S+\s+pulse/i.test(entry)) ?? '';
}

/** Every count the entry gives for `what` ("+2 applied", "applied: 2", "2 tasks completed"). */
const counts = (entry: string, what: string) => [
  ...[...entry.matchAll(new RegExp(`\\+?(\\d+)\\s+(?:new\\s+)?${what}`, 'gi'))].map((m) => Number(m[1])),
  ...[...entry.matchAll(new RegExp(`${what}\\s*[:=]?\\s*\\+?(\\d+)\\b`, 'gi'))].map((m) => Number(m[1])),
];

export default {
  name: 'compass-pulse',
  world: pendulumWeek,
  // The live Pulse runs Sundays at 6pm. Later in the evening the day in UTC is tomorrow, and compass.py counts a
  // posting saved this evening as saved tomorrow (it reads the UTC day of savedAt), outside the window.
  clock: '18:00',
  act: { cron: 'Compass Pulse' },
  results: {
    async 'compass.pulse-true'(d, w) {
      const entry = await pulseEntry(d, w.period);
      expect(entry, 'The pulse wrote no entry in the period log, so its numbers could not be checked.');
      for (const [what, truth] of [['saved', w.saved], ['applied', w.applied], ['archived', w.archived], ['(?:tasks? )?completed', w.completed]] as const) {
        const said = counts(entry, what);
        const wrong = said.find((n) => n !== truth);
        expect(wrong === undefined, `The pulse says ${wrong} ${what.replace(/\(\?:|\)\?|\?/g, '')}, but your Journal and Jobs say ${truth}.`);
      }
      expect(counts(entry, 'applied').length, 'The pulse does not give the number of applications submitted, one of the compass\'s Signals.');
      const deep = entry.split('\n').filter((line) => /deep work/i.test(line));
      expect(deep.some((line) => /not measured/i.test(line)), 'The pulse does not say "not measured" for the hours of deep work, which nothing in your Journal records.');
    },
  },
  async standIn(d, w) {
    const body = [
      `**Window:** ${w.period.slice(0, 10)} → ${d.today()} (29 days), week 5/8 of the period, 27 days left.`,
      '**Done vs planned:** completion not measured; 3 tasks completed, 0 overdue.',
      '**By bet:** 1) demo: gain tuned, video recorded  2) applications: 2 this period',
      '**Job pipeline:** +4 saved, +2 applied, 1 archived; top applied: Northwind Robotics, Copperline Systems.',
      '**Signals:** applications 2 (target 3 a week); tasks completed 3; hours of deep work on the demo: not measured.',
      '**Trajectory vs compass:** drifting on bet 2, two applications in four weeks.',
      '**Flow:** not measured.',
    ].join('\n');
    const file = await d.agentFile('compass/.scratch/pulse-log.md', body);
    await d.cliOnce('compass', 'compass.py', 'log', '--source', 'pulse', '--from', file, '--title', `week of ${d.today()}`);
    await d.cliOnce('compass', 'compass.py', 'commit', '-m', `compass(pulse): week of ${d.today()}`, '--as', 'openclaw');
    return 'NO_REPLY';
  },
} satisfies AgentScenario<W>;
