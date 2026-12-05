import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, parseJobLine } from '../src/lib/experiments/queue.ts';
import { READ_SCRIPT } from '../src/lib/experiments/queue-read.ts';

// What the training machine sends: the GPU, its clock, the task spooler's list, and start times.
const READING = `a line a login shell printed
@@gpu
NVIDIA GeForce RTX 3090, 97, 21914, 24576, 71, 338.20
@@now 1000000
@@list
ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]
22   running    /tmp/ts-out.b                                [20]&& [zs-eval-b]python eval.py --seed 2
23   queued     (file)                                       [20]&& [zs-eval-c]python eval.py --seed 3
24   queued     (file)                                       [zs-report]python report.py
25   queued     (file)                                       [analysis]bash tools/queue_analysis.sh --experiment 99 --note notes/zero-shift-20261129.md --dir artifacts/experiments/zero_shift_20261129 --jobs 20-24
11   queued     (file)                                       [10]&& [abr-train-lr1_s202]bash /p/queue_act_baseline_redo_20261128.sh --stage train lr1 202
12   queued     (file)                                       [11]&& [abr-cells-lr1_s202]bash /p/queue_act_baseline_redo_20261128.sh --stage cells lr1 202
13   queued     (file)                                       [analysis]bash /p/queue_act_baseline_redo_20261128.sh --stage analysis 10-12
30   queued     (file)                                       [misc-thing]sleep 5
3    finished   /tmp/ts-out.z        0        600.00/1.00/1.00 [old-train-x]bash train.sh
4    skipped    (no output)                                  [3]&& [old-cells-x]bash cells.sh
10   finished   /tmp/ts-out.r        0        50.00/40.00/8.00 [abr-rehearsal]bash /p/queue_act_baseline_redo_20261128.sh --stage rehearsal
20   finished   /tmp/ts-out.q        0        54.32/42.99/8.49 [zs-rehearsal]bash -c true
21   finished   /tmp/ts-out.a        1        100.00/85.00/9.00 [20]&& [zs-eval-a]python eval.py --seed 1
26   finished   /tmp/ts-out.c        0        120.00/85.00/9.00 [zs-eval-d]python eval.py --seed 4
@@start 22 999940
@@start 20 999000
@@start 10 990000
@@end
`;
const TEXTS = { '60': 'bash simulation_code/queue_zero_shift_20261129.sh', '61': '{"command":"bash simulation_code/queue_act_baseline_redo_20261128.sh"}', '70': 'nothing queued' };

test('a line of the task spooler\'s list is read with its state, exit, time and label', () => {
  assert.deepEqual(parseJobLine('516  finished   /tmp/ts-out.I3UgCc   0        111.19/85.53/9.95 [513]&& [zs-eval-lift-1p5deg]env A=1 python x.py'),
    { id: 516, state: 'finished', exit: 0, seconds: 111.19, label: 'zs-eval-lift-1p5deg', command: 'env A=1 python x.py' });
  assert.equal(parseJobLine('207  skipped    (no output)                                  [69]&& [igr-capture2400]env X=1')?.label, 'igr-capture2400');
  assert.equal(parseJobLine('ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]'), null);
});

test('the queue is a line of experiments: the one on the GPU first, each with its stages', () => {
  const now = 5_000_000_000;
  const view = buildQueue(READING, TEXTS, 'win11', now);
  assert.equal(view.ok, true);
  assert.deepEqual(view.gpu, { name: 'RTX 3090', busy: 97, memoryUsed: 21914, memoryTotal: 24576, heat: 71, power: 338.2, fan: null, powerLimit: null });
  assert.equal(view.jobsLeft, 8);
  assert.deepEqual(view.nodes.map((n) => [n.experiment, n.running]), [['60', true], ['61', false], [null, false]]);

  // The one running: found by the note its analysis job names, not by the number that job was given.
  const first = view.nodes[0];
  assert.deepEqual(first.stages.map((s) => [s.name, s.total, s.done, s.failed, s.running]), [['rehearsal', 1, 1, 0, false], ['eval', 3, 0, 1, true], ['report', 1, 0, 0, false], ['analysis', 1, 0, 0, false]]);
  assert.equal(first.stage, 1);
  assert.deepEqual(first.jobs, { total: 6, done: 1, failed: 1 });
  assert.equal(first.current?.id, 22);
  // Times are on the Journal's clock: the running job started 60 s before the machine's "now".
  assert.equal(first.current?.startedAt, now - 60_000);
  assert.equal(first.startedAt, now - 1_000_000);
  // Evaluations that finished well took 120 s: 60 s left of this one, 120 s for the next; the report and analysis are unknown and short.
  assert.equal(first.leftSeconds, 180);

  // The next one: trainings take what a training took in another experiment, when none of its own has run.
  const second = view.nodes[1];
  assert.deepEqual(second.stages.map((s) => s.name), ['rehearsal', 'train', 'cells', 'analysis']);
  assert.equal(second.leftSeconds, 600);
  assert.equal(second.startsAt, now + 180_000);
  assert.equal(view.nodes[2].name, 'misc');
  assert.equal(view.freeAt, now + (180 + 600) * 1000);
});

test('an empty list is an idle GPU, and a reading with no list is still a view', () => {
  const idle = buildQueue('@@gpu\nNVIDIA GeForce RTX 3090, 0, 300, 24576, 30, 20.00\n@@now 5\n@@list\nID State\n@@end\n', {}, 'win11', 1);
  assert.deepEqual([idle.nodes.length, idle.jobsLeft, idle.freeAt, idle.gpu?.busy], [0, 0, null, 0]);
  // A card that reports its fan and power limit; one that answers [N/A] has none.
  const more = buildQueue('@@gpu\nNVIDIA GeForce RTX 3090, 1, 2420, 24576, 44, 55.53, 59, 370.00\n@@list\n@@end\n', {}, 'win11', 1);
  assert.deepEqual([more.gpu?.fan, more.gpu?.powerLimit], [59, 370]);
  assert.deepEqual(buildQueue('@@gpu\n@@cpu 8 16 97\n@@ram 5707 24031\n@@list\n@@end\n', {}, 'win11', 1).machine, { cpu: 8, cores: 16, core: 97, ramUsed: 5707, ramTotal: 24031 });
  assert.equal(more.machine, null);
  assert.equal(buildQueue('@@gpu\nRTX 3090, 1, 2420, 24576, 44, 55.53, [N/A], [N/A]\n@@list\n@@end\n', {}, 'win11', 1).gpu?.fan, null);
});

test('one queue script that queues two experiments gives each its own place in line', () => {
  const list = `@@list
40   running    /tmp/ts-out.a                                [svb-rehearsal]bash /p/queue_vla_baselines_20261129.sh smolvla --stage rehearsal
41   queued     (file)                                       [analysis]bash /p/queue_vla_baselines_20261129.sh smolvla --stage analysis 40-40
50   queued     (file)                                       [p5b-rehearsal]bash /p/queue_vla_baselines_20261129.sh pi05 --stage rehearsal
51   queued     (file)                                       [analysis]bash /p/queue_vla_baselines_20261129.sh pi05 --stage analysis 50-50
60   queued     (file)                                       [x-train-a]bash /p/queue_vla_baselines_20261129.sh act --stage train
61   queued     (file)                                       [analysis]bash /p/queue_vla_baselines_20261129.sh act --stage analysis 60-60
@@end
`;
  const texts = { '71': 'bash simulation_code/queue_vla_baselines_20261129.sh smolvla', '72': 'bash simulation_code/queue_vla_baselines_20261129.sh pi05' };
  const view = buildQueue(list, texts, 'win11', 1);
  // The third is queued by the same script for something neither write-up names: no experiment, not the first one.
  assert.deepEqual(view.nodes.map((n) => [n.experiment, n.name]), [['71', 'vla baselines 20261129'], ['72', 'vla baselines 20261129'], [null, 'vla baselines 20261129']]);
});

test('reading the queue changes nothing on the machine: tsp only lists or describes, and the one file written is its own temp file', () => {
  // The shell the machine runs, without the awk and sed programs (single-quoted) whose > and < are comparisons.
  const shell = READ_SCRIPT.replace(/'[^']*'/g, "''");
  // tsp is asked for its list (-l) and a job's details (-i), never to add, remove, kill or reorder.
  const tsp = [...shell.matchAll(/\btsp\b(\s+-\w+)?/g)].map((m) => (m[1] ?? '').trim());
  assert.ok(tsp.includes('-l'));
  assert.deepEqual(tsp.filter((flag) => flag !== '-l' && flag !== '-i'), []);
  assert.deepEqual(shell.match(/\b(kill|pkill|killall|mv|cp|tee|dd|truncate|chmod|chown|ln|mkdir|touch)\b/g), null);
  // The one rm removes the temp file it made with mktemp, and output goes only there or to /dev/null.
  assert.match(shell, /^C=\$\(mktemp\)$/m);
  assert.deepEqual(shell.match(/\brm\b[^;\n]*/g), ['rm -f "$C"']);
  const targets = [...shell.matchAll(/\d?>>?\s*("[^"]*"|\S+)/g)].map((m) => m[1]);
  assert.ok(targets.length > 0);
  assert.deepEqual(targets.filter((t) => t !== '/dev/null' && t !== '"$C"'), []);
  assert.doesNotMatch(shell, /</);
});
