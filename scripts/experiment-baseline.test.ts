// The baseline line of an experiment's charts (src/lib/experiments/baseline.ts): which metrics of the baseline runs
// a chart draws, how W&B's rows become points, and that the lines are read once and kept. W&B is a stand-in here:
// nothing is asked of the network.
import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baselineLabel, baselineMetrics, baselinePoints, forgetBaseline, readBaseline, withBaseline, type Ask } from '../src/lib/experiments/baseline.ts';
import type { ChartsSpec } from '../src/lib/experiments/charts.ts';
import type { LiveChart, MonitorChart } from '../src/lib/experiments/launches.ts';

const chart = (key: string, more: Partial<LiveChart> = {}): LiveChart => ({ key, title: key, caption: '', metrics: ['03_training/loss'], x: '03_training/step', runs: '', lineBy: 'run', log: true, good: 'down', marks: [], ...more });
const JOINTS = ['03_training/loss_elbow_flex', '03_training/loss_gripper'];
const CHARTS = [
  chart('loss'),
  chart('l1', { baseline: JOINTS }),
  chart('speed', { metrics: ['04_throughput/samples_per_s'], log: false, baseline: 'none' }),
  chart('poses', { metrics: ['02_generalisation/pose/*'], lineBy: 'metric' }),
];
const SPEC: ChartsSpec = {
  results: 'results/61', wandb: { entity: 'me', project: 'so-arm101', group: 'act' }, charts: CHARTS,
  baseline: { label: '52M ACT baseline', runs: ['abr-base_s101', 'abr-base_s202', 'abr-gone_s303'] },
};
const drawn = (charts: LiveChart[]): MonitorChart[] => charts.map((c) => ({ ...c, series: [] }));

/** W&B as a stand-in: two of the three runs exist, one of them twice (started again); it counts what it is asked. */
function wandb(): { ask: Ask; asked: { runs: number; history: string[] } } {
  const asked = { runs: 0, history: [] as string[] };
  const ask: Ask = async (query, variables) => {
    if (query.includes('runs(')) {
      asked.runs += 1;
      assert.deepEqual(JSON.parse(variables.f as string), { display_name: { $in: SPEC.baseline!.runs } });
      return { project: { runs: { edges: [
        { node: { name: 'aaa', displayName: 'abr-base_s101', historyLineCount: 12 } },
        { node: { name: 'aab', displayName: 'abr-base_s101', historyLineCount: 2100 } },
        { node: { name: 'bbb', displayName: 'abr-base_s202', historyLineCount: 2025 } },
      ] } } };
    }
    asked.history.push(variables.n as string);
    const specs = (variables.specs as string[]).map((s) => JSON.parse(s) as { keys: string[]; samples: number });
    assert.deepEqual(specs.map((s) => s.keys), [['03_training/step', '03_training/loss'], ['03_training/step', ...JOINTS]]);
    const lift = variables.n === 'bbb' ? 1 : 0;
    return { project: { run: { sampledHistory: [
      [{ '03_training/step': 100, '03_training/loss': 0.9 + lift }, { '03_training/step': 200, '03_training/loss': 0.5 + lift }],
      [{ '03_training/step': 100, [JOINTS[0]!]: 0.2, [JOINTS[1]!]: 0.4 }, { '03_training/step': 200, [JOINTS[0]!]: 0.1, [JOINTS[1]!]: 0.1 }],
    ] } } };
  };
  return { ask, asked };
}

let dir: string;
const saved = { ...process.env };
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baseline-')); });
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { process.env.BACKEND_DATA_DIR = fs.mkdtempSync(path.join(dir, 'data-')); forgetBaseline(); });

test('a chart draws its own metric of the baseline, the mean of the ones it names, or no line', () => {
  assert.deepEqual(CHARTS.map(baselineMetrics), [['03_training/loss'], JOINTS, null, null]);
  assert.equal(baselineMetrics(chart('same', { baseline: 'same' }))![0], '03_training/loss');
  assert.equal(baselineMetrics(chart('two', { metrics: ['a', 'b'] })), null);       // several lines of its own: no one baseline line
  assert.equal(baselineLabel('52M ACT baseline', CHARTS[0]!), '52M ACT baseline');
  assert.equal(baselineLabel('52M ACT baseline', CHARTS[1]!), '52M ACT baseline, mean of 2 parts');
});

test('rows become points: the mean of the metrics, the last row of a step logged twice, in step order, above zero on a log chart', () => {
  const rows = [
    { s: 300, a: 0.3, b: 0.5 }, { s: 100, a: 1, b: 3 }, { s: 200, a: 9, b: 9 }, { s: 200, a: 0.2, b: 0.4 },   // step 200 logged twice (a run resumed)
    { s: 400, a: 0.1 }, { s: 500, a: 'NaN', b: 1 }, { s: null, a: 1, b: 1 }, { s: 600, a: -1, b: 0.5 },
  ];
  const round = (points: [number, number][]) => points.map(([x, y]) => [x, +y.toFixed(6)]);
  assert.deepEqual(round(baselinePoints(rows, 's', ['a', 'b'], true, 300)), [[100, 2], [200, 0.3], [300, 0.4]]);
  assert.deepEqual(round(baselinePoints(rows, 's', ['a', 'b'], false, 300)), [[100, 2], [200, 0.3], [300, 0.4], [600, -0.25]]);
  assert.deepEqual(baselinePoints(rows, 's', ['a'], true, 2).map((p) => p[0]), [100, 400]);       // thinned, the last kept
  assert.deepEqual(baselinePoints(null, 's', ['a'], true, 300), []);
});

test('the baseline runs are found by name, the one that logged most when a name is used twice; a run W&B lacks is left out', async () => {
  const { ask, asked } = wandb();
  const lines = await readBaseline(SPEC, 300, ask);
  assert.deepEqual(asked, { runs: 1, history: ['aab', 'bbb'] });
  assert.deepEqual(Object.keys(lines), ['loss', 'l1']);
  assert.deepEqual(lines.loss, [{ name: 'abr-base_s101', points: [[100, 0.9], [200, 0.5]] }, { name: 'abr-base_s202', points: [[100, 1.9], [200, 1.5]] }]);
  assert.deepEqual(lines.l1!.map((line) => line.points.map((p) => +p[1].toFixed(6))), [[0.3, 0.1], [0.3, 0.1]]);
  assert.deepEqual(await readBaseline({ ...SPEC, baseline: undefined }, 300, ask), {});
});

test('the lines are read once and kept: again only when asked or when other runs or charts are named; W&B failing keeps the last ones', async () => {
  const { ask, asked } = wandb();
  const first = await withBaseline('61', SPEC, drawn(CHARTS), false, 300, ask);
  assert.deepEqual(first.map((c) => c.base?.label), ['52M ACT baseline', '52M ACT baseline, mean of 2 parts', undefined, undefined]);
  assert.equal(first[0]!.base!.series.length, 2);
  assert.equal(asked.runs, 1);
  await withBaseline('61', SPEC, drawn(CHARTS), false, 300, ask);
  assert.equal(asked.runs, 1);                                  // kept
  await withBaseline('61', SPEC, drawn(CHARTS), true, 300, ask);
  assert.equal(asked.runs, 2);                                  // "Read again"
  const down: Ask = async () => { throw new Error('W&B answered 503.'); };
  const stale = await withBaseline('61', SPEC, drawn(CHARTS), true, 300, down);
  assert.equal(stale[0]!.base!.series.length, 2);               // the kept lines stay
  const other = { ...SPEC, baseline: { label: 'Other', runs: ['abr-base_s202'] } };
  assert.deepEqual((await withBaseline('61', other, drawn(CHARTS), false, 300, down)).map((c) => c.base), [undefined, undefined, undefined, undefined]);   // other runs, and W&B is down: no line
  // An experiment that names no baseline is never asked about.
  assert.deepEqual(await withBaseline('62', { ...SPEC, baseline: undefined }, drawn(CHARTS), false, 300, down), drawn(CHARTS));
});

test('without a key nothing is asked and the charts are whole', async () => {
  delete process.env.WANDB_API_KEY;
  const charts = await withBaseline('61', SPEC, drawn(CHARTS), false, 300);
  assert.deepEqual(charts, drawn(CHARTS));
});
