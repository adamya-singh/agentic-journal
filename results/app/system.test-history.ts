import { expect, world, type AppCheck, type Doors } from '../kit/checks';

type Entry = { kind: string; at: string; outcome: string; detail?: string; commit?: string; model?: string };
type Row = { id: string; recent?: { at: string; kind: string; outcome: string }[] };

/** A result's runs as the Status page shows them when he opens it: newest first. */
const runsOf = async (d: Doors, result: string): Promise<Entry[]> =>
  (await d.get(`/api/results/history?result=${result}&limit=50`)).data.entries;

/** The marks on a result's row of the Status page's Results. */
async function rowMarks(d: Doors, result: string): Promise<string[]> {
  const rows = ((await d.get('/api/results')).data.areas as { results: Row[] }[]).flatMap((area) => area.results);
  return (rows.find((row) => row.id === result)?.recent ?? []).map((mark) => `${mark.kind} ${mark.outcome}`);
}

const same = (a: Entry, b: Entry) => JSON.stringify(a) === JSON.stringify(b);

/** An experiment of the first project (the one the live check reads) that is running. */
const runningExperiment = world(async (d) => {
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', name: 'Energy shaping' });
  const { experiment } = await d.post('/api/experiments', {
    op: 'create', experiment: { direction: direction.id, question: 'Can the pendulum swing up from rest in under 5 s?', status: 'running' },
  });
  return experiment.id as string;
});

export default {
  result: 'system.test-history',
  ways: {
    async 'a test passes, then breaks, then an agent run passes: every run stays, newest first'(d) {
      const result = 'home.done';
      const hour = 60 * 60_000;
      const now = d.now().getTime();
      const at = (hoursAgo: number) => new Date(now - hoursAgo * hour).toISOString();
      const why = 'The task you marked done is still on Sunrise.';
      await d.testRunSaved({ kind: 'app', result, outcome: 'works', commit: 'aaa1111', at: at(3) });
      await d.testRunSaved({ kind: 'app', result, outcome: 'broken', detail: why, commit: 'bbb2222', at: at(2) });
      const two = await runsOf(d, result);
      expect(two.length === 2, `A result whose test ran twice shows ${two.length} runs, not both.`);
      expect(two[0].at === at(2) && two[1].at === at(3), 'The runs of a result are not shown newest first, each with the time it ran.');
      expect(two[0].outcome === 'broken' && two[1].outcome === 'passed', 'The runs of a result do not say which passed and which broke.');
      expect(two[0].detail === why, 'A run that broke does not say why.');
      expect(two[0].commit === 'bbb2222' && two[1].commit === 'aaa1111', 'A run does not say which commit it tested.');
      expect((await rowMarks(d, result)).join() === 'app broken,app passed', "The result's row does not show its last runs, newest first.");

      await d.testRunSaved({ kind: 'agent', result, outcome: 'works', commit: 'ccc3333', model: 'test-model', seconds: 61, tokens: 12_000, scenario: 'mark done', at: at(1) });
      const three = await runsOf(d, result);
      expect(three.length === 3, `After a third run the result shows ${three.length} runs: a later run removed an earlier one.`);
      expect(three[0].kind === 'agent' && three[0].outcome === 'passed' && three[0].at === at(1), 'The newest run is not shown first.');
      expect(three[0].model === 'test-model' && three[0].commit === 'ccc3333', 'An agent run does not say its model and commit.');
      expect(same(three[1], two[0]) && same(three[2], two[1]), 'A later run changed what an earlier run says.');
      expect((await rowMarks(d, result)).join() === 'agent passed,app broken,app passed', "The result's row does not show its newest run.");
    },
    async 'a live result changes state twice: one entry per change, none while it stays'(d) {
      const result = 'exp.new-result';
      const live = async () => (await runsOf(d, result)).filter((entry) => entry.kind === 'live');
      await d.resultsTick();
      const first = await live();
      expect(first.length === 1 && first[0].outcome === 'arriving', "A live result's first reading is not in its history.");
      await d.resultsTick();
      expect((await live()).length === 1, 'A live result that stayed the same got a new entry in its history.');

      const id = await runningExperiment(d);
      await d.post('/api/experiments', { op: 'update', id, patch: { status: 'worked', answer: 'Yes: up in 3.2 s from rest.' } });
      await d.resultsTick();
      await d.resultsTick();
      const second = await live();
      expect(second.length === 2, `A live result that changed state once has ${second.length - 1} new entries, not one.`);
      expect(second[0].outcome === 'waiting-on-you' && Date.parse(second[0].at) >= Date.parse(first[0].at), 'The change of a live result is not its newest entry.');
      expect(same(second[1], first[0]), 'A change of a live result changed its earlier entry.');

      await d.post('/api/experiments', { op: 'review', id, reviewed: true });
      await d.resultsTick();
      const third = await live();
      expect(third.length === 3 && third[0].outcome === 'arriving', 'A live result that changed back has no entry for it.');
      expect(same(third[1], second[0]) && same(third[2], first[0]), 'A later change removed or changed an earlier entry.');
      expect((await rowMarks(d, result)).join() === 'live arriving,live waiting-on-you,live arriving', "The live result's row does not show its changes, newest first.");
    },
  },
} satisfies AppCheck;
