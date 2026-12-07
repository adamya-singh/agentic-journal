// An experiment's launch and its charts (src/lib/experiments/launches.ts, charts.ts, launch-pc.ts, /api/experiments/launch
// and /api/experiments/charts), against a
// stand-in `ssh` that plays the training machine: it answers a send with a receipt, an error receipt, ssh's own
// failure (exit 255), or the start marker and then nothing; it answers a chart read with a file, and keeps what it
// was given on stdin. The GPU's queue is read from a fixture (GPU_QUEUE_FIXTURE). Nothing reaches a real machine.
import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addExperiment, readStore, updateExperiment } from '../src/lib/experiments/store.ts';
import { chartsSummary, wandbUrl, type ChartsView } from '../src/lib/experiments/charts.ts';
import {
  beginSend, buildCharts, launchJobs, launchNode, metricMatches, parseMetrics, parseReceipt, planSha, readLaunch, runMatches, thin,
  type LiveChart, type MonitorView,
} from '../src/lib/experiments/launches.ts';
import type { QueueJob, QueueNode } from '../src/lib/experiments/queue.ts';

let dir: string, data: string, launch: typeof import('../src/lib/experiments/launch-pc');
let route: typeof import('../src/app/api/experiments/launch/route');
let chartsRoute: typeof import('../src/app/api/experiments/charts/route');
let queueRead: typeof import('../src/lib/experiments/queue-read');
const saved = { ...process.env };
const write = (file: string, text: string, mode = 0o644) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode }); };
const mode = (m: string) => fs.writeFileSync(path.join(dir, 'mode'), m);
const sshCalls = () => (fs.existsSync(path.join(dir, 'ssh.log')) ? fs.readFileSync(path.join(dir, 'ssh.log'), 'utf8').trim().split('\n').filter(Boolean) : []);
const URL = 'http://127.0.0.1:3000/api/experiments/launch';
const json = async (response: Response) => ({ status: response.status, body: await response.json() });
const put = (body: unknown) => route.PUT(new Request(URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const post = (body: unknown) => route.POST(new Request(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const get = async (id: string) => (await json(await route.GET(new Request(`${URL}?id=${id}`)))).body.data as MonitorView | null;
const CHARTS_URL = 'http://127.0.0.1:3000/api/experiments/charts';
const getCharts = async (id: string, fresh = false) => (await json(await chartsRoute.GET(new Request(`${CHARTS_URL}?id=${id}${fresh ? '&fresh=1' : ''}`)))).body.data as ChartsView | null;
const putCharts = (body: unknown) => chartsRoute.PUT(new Request(CHARTS_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));

const RECEIPT = { ok: true, experiment: '54', launchId: 'x', queued: { first: 60, last: 62, analysis: 63 }, jobs: 3, at: '2026-12-01T14:10:00Z', already: false };
const CHARTS: LiveChart[] = [
  { key: 'loss', title: 'Training loss', caption: 'How well each run fits its demonstrations.', metrics: ['03_training/loss'], x: '03_training/step', runs: '', lineBy: 'run', log: true, good: 'down', marks: [] },
  { key: 'gen', title: 'Held-out successes', caption: 'Out of 30 held-out placements.', metrics: ['02_generalisation/*'], x: '03_training/step', runs: 'train_s2*', lineBy: 'metric', log: false, good: 'up', marks: [{ y: 24, label: 'baseline' }] },
];
const PLAN = {
  project: 'SO-ARM-101', machine: 'win11', script: 'simulation_code/queue_launch_test_20261201.sh', args: ['--seed', '202'],
  command: 'bash simulation_code/queue_launch_test_20261201.sh --seed 202', jobs: 3, gpuHours: 2.6,
  stages: [{ name: 'train', jobs: 2, hours: 2.5 }, { name: 'analysis', jobs: 1, hours: 0.1 }], results: 'artifacts/experiments/launch_test_20261201',
  rehearsal: { at: '2026-12-01T14:05:00Z', ok: true, sha256: 'a'.repeat(64), checks: [{ text: 'every job dry-ran', ok: true }] },
  wandb: { entity: 'me', project: 'so-arm101', group: 'launch-test' }, charts: CHARTS,
};
// The training machine's queue once the launch is in it: another experiment on the GPU, then ours.
const QUEUE = (ours: string) => `@@gpu
NVIDIA GeForce RTX 3090, 97, 21914, 24576, 71, 338.20
@@now 1000000
@@list
ID   State      Output               E-Level  Times(r/u/s)   Command [run=1/1]
50   running    /tmp/ts-out.b                                [abr-train-lr1_s202]bash /p/queue_act_baseline_redo_20261128.sh --stage train lr1 202
51   queued     (file)                                       [analysis]bash /p/queue_act_baseline_redo_20261128.sh --stage analysis 50-50
${ours}
40   finished   /tmp/ts-out.z        0        600.00/1.00/1.00 [old-train-x]bash train.sh
@@start 50 999940
@@end
`;
const WAITING = `60   queued     (file)                                       [lt-train-s202]bash /p/queue_launch_test_20261201.sh --stage train s202
61   queued     (file)                                       [lt-train-s303]bash /p/queue_launch_test_20261201.sh --stage train s303
62   queued     (file)                                       [lt-report]bash /p/queue_launch_test_20261201.sh --stage report
63   queued     (file)                                       [analysis]bash /p/queue_launch_test_20261201.sh --stage analysis 60-62`;
const FINISHED = `60   finished   /tmp/ts-out.a        0        500.00/1.00/1.00 [lt-train-s202]bash x
61   finished   /tmp/ts-out.b        1        20.00/1.00/1.00 [lt-train-s303]bash x
62   finished   /tmp/ts-out.c        0        5.00/1.00/1.00 [lt-report]bash x
63   finished   /tmp/ts-out.d        0        5.00/1.00/1.00 [analysis]bash /p/queue_launch_test_20261201.sh --stage analysis 60-62`;
const METRICS = {
  ok: true,
  runs: [{ name: 'train_s202', state: 'running', step: 1200, steps: 40000, wandbUrl: 'https://wandb.ai/me/so-arm101/runs/abc', updatedAt: 1796000000 },
    { name: 'train_s303', state: 'waiting', step: 0, steps: 40000, wandbUrl: 'javascript:alert(1)', updatedAt: 0 }],
  series: [
    { run: 'train_s202', metric: '03_training/loss', points: [[200, 0.5], [0, 0], [100, 0.9]] },
    { run: 'train_s202', metric: '02_generalisation/held_out', points: [[0, 3], [1000, 12]] },
    { run: 'train_s202', metric: '02_generalisation/nominal', points: [[0, 1], [1000, 2]] },
  ],
  readAt: 1,
};

before(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'launch-test-')));
  // The stand-in ssh: logs its arguments, keeps its stdin, and answers as the mode file says.
  write(path.join(dir, 'ssh'), `#!/bin/sh
printf '%s\\n' "$*" | tr '\\n' ' ' >> ${dir}/ssh.log; echo >> ${dir}/ssh.log
cat > ${dir}/stdin
case "$*" in *journal_metrics.py*) printf 'AJ-PIPE-1\\nsandbox chatter\\n'; cat ${dir}/metrics.out; exit 0 ;; esac
case "$(cat ${dir}/mode)" in
  down) echo "ssh: connect to host win11 port 22: Connection timed out" >&2; exit 255 ;;
  hang) printf 'AJ-PIPE-1\\n'; exec sleep 30 ;;
  error) printf 'AJ-PIPE-1\\n@@launch {"ok":false,"experiment":"54","launchId":"x","error":"tsp is not running","retry":true}\\n'; exit 1 ;;
  final) printf 'AJ-PIPE-1\\n@@launch {"ok":false,"experiment":"54","launchId":"x","error":"the script changed since its rehearsal","retry":false}\\n'; exit 1 ;;
  slow) printf 'AJ-PIPE-1\n@@launch {"ok":false,"experiment":"54","launchId":"x","retry":true,"error":"The queue script is still running after 100 s. It will finish on its own and write its receipt; check again in a minute."}\n'; exit 1 ;;
  busy) printf 'AJ-PIPE-1\n@@launch {"ok":false,"experiment":"54","launchId":"x","error":"no receipt","retry":true,"inProgress":true}\n'; exit 1 ;;
  norec) printf 'AJ-PIPE-1\\n@@launch {"ok":false,"experiment":"54","launchId":"x","error":"no receipt","retry":true}\\n'; exit 1 ;;
  already) printf 'AJ-PIPE-1\\n@@launch %s\\n' '${JSON.stringify({ ...RECEIPT, already: true })}' ;;
  ok) sleep 0.3; printf 'Welcome to the PC\\nAJ-PIPE-1\\nqueued 3 jobs\\n@@launch %s\\n' '${JSON.stringify(RECEIPT)}' ;;
esac
`, 0o755);
  write(path.join(dir, 'metrics.out'), `@@metrics ${JSON.stringify(METRICS)}\n`);
  write(path.join(dir, 'queue.txt'), QUEUE(WAITING));
  Object.assign(process.env, {
    CODE_AGENTS_SSH: path.join(dir, 'ssh'), CODE_AGENTS_SSH_CONTROL: 'none', GPU_QUEUE_FIXTURE: path.join(dir, 'queue.txt'), GPU_QUEUE_HOST: 'win11',
  });
  delete process.env.LAUNCH_DISABLED;
  delete process.env.LAUNCH_ROOT;
  delete process.env.MONITOR_METRICS_FIXTURE;
  launch = await import('../src/lib/experiments/launch-pc');
  route = await import('../src/app/api/experiments/launch/route');
  chartsRoute = await import('../src/app/api/experiments/charts/route');
  queueRead = await import('../src/lib/experiments/queue-read');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
  fs.rmSync(path.join(dir, 'ssh.log'), { force: true });
  delete process.env.LAUNCH_DISABLED;
  delete process.env.MONITOR_METRICS_FIXTURE;
  write(path.join(dir, 'queue.txt'), QUEUE(WAITING));
  queueRead.forgetQueue();
  launch.forgetMetrics();
  mode('ok');
  // Planned as production's are, before numbers were given at the start: its key is its old number, 54.
  assert.equal(addExperiment({ question: 'Does the launch button work?', status: 'running' }, '2026-11-30').id, '54');
  updateExperiment('54', { status: 'planned' });
});
const planned = async () => { assert.equal((await json(await put({ id: '54', plan: PLAN }))).status, 200); return readLaunch('54')!; };

test('a plan is kept under the experiment and makes a planned one ready to queue; one without a plan has none', async () => {
  assert.equal(await get('54'), null);
  assert.equal(await get('53'), null);
  const l = await planned();
  assert.equal(l.state, 'ready');
  assert.equal(l.planSha, planSha(l.plan));
  assert.equal(l.plan.charts[0]!.x, '03_training/step');
  assert.equal(readStore().experiments.find((e) => e.id === '54')!.status, 'ready');
  // Its shape is checked as a write-up's is.
  const twice = await json(await put({ id: '54', plan: { ...PLAN, charts: [CHARTS[0], CHARTS[0]] } }));
  assert.deepEqual([twice.status, twice.body.error], [400, 'Two charts are called "loss".']);
  const stars = await json(await put({ id: '54', plan: { ...PLAN, charts: [{ ...CHARTS[0], metrics: ['a/*/*'] }] } }));
  assert.match(stars.body.error, /charts\.0\.metrics\.0: A metric may have one \* at most/);
  assert.equal((await json(await put({ id: '99', plan: PLAN }))).status, 404);
  const view = (await get('54'))!;
  assert.equal(view.blocked, '');
  // Before it is sent: everything in line is ahead of it, and nothing is read for charts.
  assert.equal(view.queue.ahead, 6);
  const charts = (await getCharts('54'))!;
  assert.deepEqual([charts.source, charts.started, charts.live, charts.readAt], ['launch', false, false, 0]);
  assert.equal(charts.charts.every((c) => c.series.length === 0), true);
  assert.equal(charts.wandbUrl, 'https://wandb.ai/me/so-arm101/groups/launch-test');
  assert.equal(sshCalls().length, 0);
});

test('Send runs the one fixed command once, records the receipt and makes the experiment running from the day it was sent', async () => {
  const l = await planned();
  const sent = await json(await post({ id: '54', action: 'send', planSha: l.planSha, position: 'end' }));
  assert.equal(sent.status, 200);
  assert.equal(sent.body.data.state, 'queued');
  assert.deepEqual(sent.body.data.jobs, { first: 60, last: 62, analysis: 63 });
  const calls = sshCalls();
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /-- win11 exec .*cd '\\''\/home\/win10ubuntu\/projects\/SO-ARM-101'\\'' && tools\/journal_launch\.sh send 54 [0-9a-f-]{36} end'/);
  assert.equal(calls[0]!.includes(sent.body.data.launchId), true);
  const e = readStore().experiments.find((x) => x.id === '54')!;
  assert.equal(e.status, 'running');
  assert.equal(e.when, '2026-12-01');
  // Pressed again, or the plan written again: refused, and nothing more reaches the machine.
  const again = await json(await post({ id: '54', action: 'send', planSha: l.planSha }));
  assert.deepEqual([again.status, again.body.error], [409, 'Its jobs are in the queue already (jobs 60–62).']);
  assert.equal((await json(await put({ id: '54', plan: PLAN }))).status, 409);
  assert.equal(sshCalls().length, 1);
  assert.match(readLaunch('54')!.audit.map((a) => a.what).join('\n'), /Sent 3 jobs to the end of the queue[\s\S]*Queued as jobs 60–62, analysis 63/);
});

test('two sends at once make exactly one ssh call', async () => {
  const l = await planned();
  const [a, b] = await Promise.all([post({ id: '54', action: 'send', planSha: l.planSha }), post({ id: '54', action: 'send', planSha: l.planSha })].map(async (r) => json(await r)));
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(sshCalls().length, 1);
  assert.equal(readLaunch('54')!.state, 'queued');
});

test('Next after the job running now is passed to the script and recorded', async () => {
  const l = await planned();
  const sent = await json(await post({ id: '54', action: 'send', planSha: l.planSha, position: 'next' }));
  assert.equal(sent.body.data.position, 'next');
  assert.match(sshCalls()[0]!, /send 54 [0-9a-f-]{36} next'/);
  assert.match(readLaunch('54')!.audit.map((a) => a.what).join('\n'), /next after the job running now/);
  const odd = await json(await post({ id: '54', action: 'send', planSha: l.planSha, position: 'first; rm -rf /' }));
  assert.deepEqual([odd.status, odd.body.error], [400, "position is 'end' or 'next'."]);
});

test('a script that fails is a failed launch with its words; trying again is allowed only when it can help', async () => {
  let l = await planned();
  mode('error');
  const failed = (await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).body.data;
  assert.deepEqual([failed.state, failed.error, failed.retry], ['failed', 'tsp is not running', true]);
  assert.equal(readStore().experiments.find((e) => e.id === '54')!.status, 'ready');
  mode('final');
  const first = failed.launchId;
  l = readLaunch('54')!;
  const final = (await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).body.data;
  assert.notEqual(final.launchId, first);
  assert.deepEqual([final.state, final.retry], ['failed', false]);
  const refused = await json(await post({ id: '54', action: 'send', planSha: l.planSha }));
  assert.equal(refused.status, 409);
  assert.equal(sshCalls().length, 2);
  // A plan written again (rehearsed again) starts over.
  assert.equal((await planned()).state, 'ready');
});

test('a machine that does not answer leaves it ready; a send whose answer is lost is unknown until checked', async () => {
  let l = await planned();
  mode('down');
  const down = (await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).body.data;
  assert.equal(down.state, 'ready');
  assert.match(down.error, /^The PC did not answer: nothing was sent\. win11 could not be reached\.$/);
  mode('hang');
  l = readLaunch('54')!;
  const lost = await launch.sendLaunch('54', 'send', l.planSha, 'end', { timeoutMs: 1500 });
  assert.deepEqual([lost!.state, lost!.error], ['unknown', "Sent, but the PC's answer was lost. It did not answer in time."]);
  assert.equal((await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).status, 409);
  // Check asks with the same launch id; the machine has no receipt: nothing was queued, and it can be sent again.
  mode('norec');
  const checked = (await json(await post({ id: '54', action: 'check' }))).body.data;
  assert.deepEqual([checked.state, checked.error], ['ready', 'The PC has no record of it: nothing was queued.']);
  assert.match(sshCalls().at(-1)!, new RegExp(`journal_launch\\.sh check 54 ${lost!.launchId}'`));
  // Lost again; this time the machine had queued it.
  mode('hang');
  const lostAgain = await launch.sendLaunch('54', 'send', l.planSha, 'end', { timeoutMs: 1500 });
  assert.equal(lostAgain!.state, 'unknown');
  mode('already');
  const found = (await json(await post({ id: '54', action: 'check' }))).body.data;
  assert.deepEqual([found.state, found.jobs], ['queued', { first: 60, last: 62, analysis: 63 }]);
  assert.match(found.audit.at(-1).what, /in the queue already/);
  assert.equal((await json(await post({ id: '54', action: 'check' }))).status, 409);
});

test('a stale page, a failed rehearsal or a machine with sending turned off sends nothing', async () => {
  const l = await planned();
  const stale = await json(await post({ id: '54', action: 'send', planSha: 'f'.repeat(64) }));
  assert.deepEqual([stale.status, stale.body.error], [409, 'The plan changed since this page showed it. Read it again before sending.']);
  process.env.LAUNCH_DISABLED = '1';
  assert.equal((await get('54'))!.blocked, 'Sending to the queue is turned off here');
  assert.equal((await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).status, 403);
  delete process.env.LAUNCH_DISABLED;
  await json(await put({ id: '54', plan: { ...PLAN, rehearsal: { ...PLAN.rehearsal, ok: false } } }));
  const view = (await get('54'))!;
  assert.equal(view.blocked, 'Rehearse again: the script changed');
  const blocked = await json(await post({ id: '54', action: 'send', planSha: view.launch.planSha }));
  assert.deepEqual([blocked.status, blocked.body.error], [409, 'Rehearse again: the script changed.']);
  assert.equal(sshCalls().length, 0);
  // A send that never finished here (the server stopped) reads as unknown after ten minutes.
  await json(await put({ id: '54', plan: PLAN }));
  beginSend('54', 'send', readLaunch('54')!.planSha, 'end', new Date(Date.now() - 11 * 60_000));
  assert.equal(readLaunch('54')!.state, 'unknown');
});

test('a send left in sending reads as lost (unknown) once it is more than ten minutes old, and not before', async () => {
  await planned();
  const sentAt = new Date('2026-12-01T14:00:00Z');
  beginSend('54', 'send', readLaunch('54')!.planSha, 'end', sentAt);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'experiments', 'launches.json'), 'utf8')).launches['54'].state, 'sending');
  assert.equal(readLaunch('54', sentAt.getTime() + 9 * 60_000)!.state, 'sending');
  const lost = readLaunch('54', sentAt.getTime() + 11 * 60_000)!;
  assert.equal(lost.state, 'unknown');
  assert.match(lost.error, /never finished/);
});

test('once sent, the monitor finds its place in line; its charts are read over ssh with the request on stdin, and the last ones kept', async () => {
  const l = await planned();
  await post({ id: '54', action: 'send', planSha: l.planSha });
  const view = (await get('54'))!;
  const sent = sshCalls().length;
  // Its place: found by its analysis job, the experiment told by the queue script the plan names.
  assert.equal(view.queue.node?.analysis, 63);
  assert.equal(view.queue.node?.experiment, '54');
  assert.equal(view.queue.ahead, 2);
  assert.deepEqual(view.queue.jobs, { total: 3, done: 0, failed: 0, failedLabels: [], analysis: 'waiting' });
  // The launch panel reads no charts; the band does: once through the sandbox, the request on stdin.
  assert.equal(sshCalls().length, sent);
  const band = (await getCharts('54'))!;
  assert.deepEqual([band.source, band.started, band.live], ['launch', true, true]);
  const call = sshCalls().at(-1)!;
  assert.match(call, /tools\/pc_read\.sh '\\''tools\/journal_metrics\.py 54'\\''/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'stdin'), 'utf8')), { metrics: ['03_training/loss', '02_generalisation/*'], x: '03_training/step', maxPoints: 300 });
  assert.deepEqual(band.runs.map((r) => [r.name, r.wandbUrl]), [['train_s202', 'https://wandb.ai/me/so-arm101/runs/abc'], ['train_s303', '']]);
  const [loss, gen] = band.charts;
  assert.deepEqual(loss!.series.map((s) => [s.name, s.points]), [['train_s202', [[100, 0.9], [200, 0.5]]]]);   // in step order, the 0 off a log chart
  assert.deepEqual(gen!.series.map((s) => s.name), ['held_out', 'nominal']);
  assert.equal(band.stale, false);
  assert.ok(fs.existsSync(path.join(data, 'experiments', 'monitor', '54.json')));
  // Asked again within 30 s: no new read.
  const calls = sshCalls().length;
  await getCharts('54');
  assert.equal(sshCalls().length, calls);
  // The machine stops answering: the last charts, marked stale.
  launch.forgetMetrics();
  mode('down');
  write(path.join(dir, 'metrics.out'), 'bwrap: no sandbox\n');
  const stale = (await getCharts('54'))!;
  assert.equal(stale.stale, true);
  assert.equal(stale.error, 'The PC printed no charts.');
  assert.equal(stale.charts[0]!.series.length, 1);
  write(path.join(dir, 'metrics.out'), `@@metrics ${JSON.stringify(METRICS)}\n`);
});

test('the charts can come from a fixture, and a finished launch is its jobs with the analysis run', async () => {
  const l = await planned();
  await post({ id: '54', action: 'send', planSha: l.planSha });
  write(path.join(dir, 'fixture.out'), `@@metrics ${JSON.stringify({ ok: false, error: 'no run has started' })}\n`);
  process.env.MONITOR_METRICS_FIXTURE = path.join(dir, 'fixture.out');
  write(path.join(dir, 'queue.txt'), QUEUE(FINISHED));
  queueRead.forgetQueue();
  const view = (await get('54'))!;
  const band = (await getCharts('54'))!;
  assert.deepEqual([band.stale, band.error, band.runs.length], [false, 'no run has started', 0]);
  assert.equal(view.queue.node, null);
  assert.deepEqual(view.queue.jobs, { total: 3, done: 2, failed: 1, failedLabels: ['lt-train-s303'], analysis: 'done' });
  assert.equal(sshCalls().length, 1);   // the send; the charts came from the fixture
});

// ---- Charts chosen for an experiment itself (queued by hand: no launch plan)

const SPEC = { results: 'artifacts/experiments/by_hand_20261128', wandb: { entity: 'me', project: 'so-arm101', group: 'by-hand' }, charts: CHARTS };

test('an experiment queued by hand gets its charts from the first step: chosen with PUT, read while it runs, no launch plan needed', async () => {
  assert.equal(await getCharts('54'), null);
  assert.equal((await json(await putCharts({ id: '99', charts: SPEC }))).status, 404);
  assert.equal((await json(await putCharts({ id: '54' }))).body.error, 'Send {id, charts}.');
  const nine = await json(await putCharts({ id: '54', charts: { ...SPEC, charts: Array.from({ length: 9 }, (_, i) => ({ ...CHARTS[0], key: `c${i}` })) } }));
  assert.equal(nine.status, 400);
  const twice = await json(await putCharts({ id: '54', charts: { ...SPEC, charts: [CHARTS[0], CHARTS[0]] } }));
  assert.equal(twice.body.error, 'Two charts are called "loss".');
  // A caption may be longer than a launch plan's: once it is over it says what the curve showed.
  const long = { ...CHARTS[0]!, caption: 'x'.repeat(300) };
  assert.equal((await json(await putCharts({ id: '54', charts: { ...SPEC, charts: [long, CHARTS[1]] } }))).status, 200);
  assert.equal((await json(await putCharts({ id: '54', charts: { ...SPEC, charts: [{ ...long, caption: 'x'.repeat(301) }] } }))).status, 400);
  assert.equal((await json(await putCharts({ id: '54', charts: SPEC }))).status, 200);
  assert.equal(await get('54'), null);                       // still no launch
  assert.equal(readStore().experiments.find((e) => e.id === '54')!.status, 'planned');   // choosing charts changes nothing in the record

  // Planned: the band knows them and reads nothing.
  const waiting = (await getCharts('54'))!;
  assert.deepEqual([waiting.source, waiting.started, waiting.wandbUrl], ['charts', false, 'https://wandb.ai/me/so-arm101/groups/by-hand']);
  assert.equal(sshCalls().length, 0);

  updateExperiment('54', { status: 'running' });

  // Running: read through the sandbox, as a launched one is.
  const live = (await getCharts('54'))!;
  assert.deepEqual([live.started, live.live, live.runs.length], [true, true, 2]);
  assert.deepEqual(live.charts[0]!.series.map((s) => [s.name, s.points]), [['train_s202', [[100, 0.9], [200, 0.5]]]]);
  assert.match(sshCalls().at(-1)!, /tools\/journal_metrics\.py 54/);
  assert.match(chartsSummary('54'), /Its runs on W&B: https:\/\/wandb\.ai\/me\/so-arm101\/groups\/by-hand\nCharts on its Write-up tab.*Training loss \(03_training\/loss\)/);
});

test('once it is over the charts are the ones kept: read again only when asked, or when other charts are chosen', async () => {
  await putCharts({ id: '54', charts: SPEC });
  updateExperiment('54', { status: 'running' });
  await getCharts('54');
  updateExperiment('54', { status: 'worked' });
  launch.forgetMetrics();
  const calls = sshCalls().length;
  const over = (await getCharts('54'))!;
  assert.deepEqual([over.live, over.started, over.charts[0]!.series.length], [false, true, 1]);
  assert.equal(sshCalls().length, calls);                    // the kept reading; the machine is not asked
  await getCharts('54', true);
  assert.equal(sshCalls().length, calls + 1);                // "Read again"
  // Whoever analysed it chooses other charts: they are read once, then kept.
  await putCharts({ id: '54', charts: { ...SPEC, charts: [{ ...CHARTS[1], runs: '' }] } });
  launch.forgetMetrics();
  const chosen = (await getCharts('54'))!;
  assert.equal(sshCalls().length, calls + 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'stdin'), 'utf8')).metrics, ['02_generalisation/*']);
  assert.deepEqual(chosen.charts.map((c) => c.key), ['gen']);
  launch.forgetMetrics();
  await getCharts('54');
  assert.equal(sshCalls().length, calls + 2);
  // Other charts again while the machine is off: what the last reading has of them, marked stale.
  mode('down');
  write(path.join(dir, 'metrics.out'), '');
  await putCharts({ id: '54', charts: { ...SPEC, charts: [CHARTS[0]] } });
  launch.forgetMetrics();
  const dark = (await getCharts('54'))!;
  assert.deepEqual([dark.stale, dark.error], [true, 'The PC printed no charts.']);
  write(path.join(dir, 'metrics.out'), `@@metrics ${JSON.stringify(METRICS)}\n`);
});

test('charts chosen for the experiment itself come before its launch plan\'s, and removing them goes back', async () => {
  await planned();
  assert.equal((await getCharts('54'))!.source, 'launch');
  await putCharts({ id: '54', charts: { ...SPEC, charts: [CHARTS[1]] } });
  const own = (await getCharts('54'))!;
  assert.deepEqual([own.source, own.charts.length, own.wandb.group], ['charts', 1, 'by-hand']);
  await putCharts({ id: '54', charts: null });
  assert.deepEqual([(await getCharts('54'))!.source, (await getCharts('54'))!.charts.length], ['launch', 2]);
});

test('where an experiment is on W&B: its group, the project when no group is named, nowhere without a project', () => {
  assert.equal(wandbUrl({ entity: 'me', project: 'so arm', group: 'a/b c' }), 'https://wandb.ai/me/so%20arm/groups/a%2Fb%20c');
  assert.equal(wandbUrl({ entity: 'me', project: 'p', group: '' }), 'https://wandb.ai/me/p');
  assert.equal(wandbUrl({ entity: '', project: 'p', group: 'g' }), '');
});

// ---- The pieces

test('a run glob takes * and ? and nothing else; a metric takes one *', () => {
  assert.equal(runMatches('', 'anything'), true);
  assert.equal(runMatches('train_s2*', 'train_s202'), true);
  assert.equal(runMatches('train_s2*', 'eval_train_s202'), false);
  assert.equal(runMatches('s20?', 's202'), true);
  assert.equal(runMatches('a.b', 'axb'), false);
  assert.equal(runMatches('(x)', '(x)'), true);
  assert.equal(metricMatches('02_generalisation/*', '02_generalisation/held_out'), true);
  assert.equal(metricMatches('02_generalisation/*', '03_training/loss'), false);
  assert.equal(metricMatches('*/loss', '03_training/loss'), true);
  assert.equal(metricMatches('a*a', 'a'), false);
  assert.equal(metricMatches('03_training/loss', '03_training/loss_ema'), false);
});

test('charts: lines by run or metric, named by both when needed, thinned to the most points with the last kept', () => {
  const many = Array.from({ length: 1000 }, (_, i) => [i, i + 1] as [number, number]);
  const chart = { ...CHARTS[0]!, metrics: ['03_training/*'], log: false };
  const [c] = buildCharts([chart], [
    { run: 'a', metric: '03_training/loss', points: many },
    { run: 'a', metric: '03_training/lr', points: [[0, Number.NaN], [1, 2]] },
    { run: 'b', metric: '03_training/loss', points: [] },
  ], 300);
  assert.deepEqual(c!.series.map((s) => [s.name, s.points.length]), [['a · loss', 300], ['a · lr', 1]]);
  assert.deepEqual(c!.series[0]!.points.at(-1), [999, 1000]);
  assert.deepEqual(thin([[0, 1], [1, 2]], 300), [[0, 1], [1, 2]]);
  const [byMetric] = buildCharts([{ ...CHARTS[1]!, runs: '' }], [
    { run: 'r1', metric: '02_generalisation/x', points: [[0, 1]] }, { run: 'r2', metric: '02_generalisation/x', points: [[0, 2]] },
  ]);
  assert.deepEqual(byMetric!.series.map((s) => s.name), ['x · r1', 'x · r2']);
});

test('the receipt and the charts are read from the marked line only, and only for this experiment', () => {
  assert.equal(parseReceipt('nothing here', '54'), null);
  assert.equal(parseReceipt('@@launch {not json', '54'), null);
  assert.equal(parseReceipt(`@@launch ${JSON.stringify({ ...RECEIPT, experiment: '55' })}`, '54'), null);
  assert.equal(parseReceipt(`@@launch ${JSON.stringify({ ...RECEIPT, queued: { first: 9, last: 2, analysis: 10 } })}`, '54'), null);
  assert.deepEqual(parseReceipt(`chatter\n@@launch ${JSON.stringify(RECEIPT)}\n`, '54'), RECEIPT);
  assert.deepEqual(parseMetrics('x'), { ok: false, error: 'The PC printed no charts.' });
  assert.deepEqual(parseMetrics('@@metrics {"ok":true,"runs":"x"}'), { ok: false, error: 'The PC printed charts the Journal can not read.' });
});

test('the command is built only from a number, a UUID and end or next', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(launch.launchCommand('send', '75', id, 'next'), `printf '%s\\n' AJ-PIPE-1; cd '/home/win10ubuntu/projects/SO-ARM-101' && tools/journal_launch.sh send 75 ${id} next`);
  assert.equal(launch.launchCommand('check', '75', id), `printf '%s\\n' AJ-PIPE-1; cd '/home/win10ubuntu/projects/SO-ARM-101' && tools/journal_launch.sh check 75 ${id}`);
  assert.throws(() => launch.launchCommand('send', '75; reboot', id), /not an experiment number/);
  assert.throws(() => launch.launchCommand('send', '75', `${id}; reboot`), /not a UUID/);
  assert.throws(() => launch.launchCommand('send', '75', id, 'first' as 'end'), /end or next/);
  process.env.LAUNCH_ROOT = "/srv/it's here";
  assert.equal(launch.metricsCommand('75'), `printf '%s\\n' AJ-PIPE-1; cd '/srv/it'\\''s here' && tools/pc_read.sh 'tools/journal_metrics.py 75'`);
  delete process.env.LAUNCH_ROOT;
});

test('its place in line is the node of its analysis job, else the one over its range; its jobs are counted from the list', () => {
  const node = (key: string, analysis: number | null) => ({ key, analysis } as QueueNode);
  const ids = { first: 60, last: 62, analysis: 63 };
  assert.equal(launchNode([node('jobs-1-2', 3), node('jobs-60-62', 99)], ids)?.key, 'jobs-60-62');
  assert.equal(launchNode([node('jobs-60-62', 99), node('x', 63)], ids)?.key, 'x');
  assert.equal(launchNode([], ids), null);
  const job = (id: number, state: QueueJob['state'], exit: number | null = null): QueueJob => ({ id, state, exit, seconds: null, label: `j${id}`, command: '' });
  assert.deepEqual(launchJobs([job(60, 'finished', 0), job(61, 'skipped'), job(62, 'running'), job(63, 'queued')], ids), { total: 3, done: 1, failed: 1, failedLabels: ['j61'], analysis: 'waiting' });
  assert.equal(launchJobs([], ids).analysis, 'gone');
});

// ---- What the training machine's real tools print (SO-ARM-101 tools/journal_metrics.py, journal_launch.py, journal_writeup.py, 2026-12-01)

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'experiment-launch');

test('the real chart answer for runs that have not started (nulls for step, steps, W&B and time) is read, not refused', () => {
  const read = parseMetrics(fs.readFileSync(path.join(FIXTURES, 'metrics75.out'), 'utf8'));
  assert.equal(read.ok, true);
  if (!read.ok) return;
  assert.deepEqual(read.runs.map((r) => [r.name, r.state, r.step, r.steps, r.wandbUrl, r.updatedAt]),
    [['act_s202', 'waiting', 0, 0, '', 0], ['act_s101', 'waiting', 0, 0, '', 0], ['act_s303', 'waiting', 0, 0, '', 0]]);
  assert.deepEqual(read.series, []);
});

test('the real plan of experiment 75 (35 rehearsal checks, 5 charts) is accepted as it will be PUT', async () => {
  // The record grows to 75, and 75 is planned as production's was, before numbers were given at the start.
  while (addExperiment({ question: 'Filler', status: 'worked' }, '2026-11-30').id !== '75') { /* the record grows to 75 */ }
  updateExperiment('75', { status: 'planned' });
  const plan = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'plan75.json'), 'utf8'));
  const saved = await json(await put({ id: '75', plan }));
  assert.equal(saved.status, 200, saved.body.error);
  assert.equal(saved.body.data.plan.rehearsal.checks.length, 35);
  assert.equal(saved.body.data.plan.charts.length, 5);
  const view = (await get('75'))!;
  assert.equal(view.blocked, '');
  assert.equal(readStore().experiments.find((e) => e.id === '75')!.status, 'ready');
});

test('a send whose wait was cut short on the PC is unknown with Check again, never ready; a check while it runs stays unknown', async () => {
  const l = await planned();
  mode('slow');
  const slow = (await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).body.data;
  assert.deepEqual([slow.state, slow.retry], ['unknown', true]);
  assert.match(slow.error, /^The queue script is still running after 100 s/);
  assert.equal((await json(await post({ id: '54', action: 'send', planSha: l.planSha }))).status, 409);
  mode('busy');
  const busy = (await json(await post({ id: '54', action: 'check' }))).body.data;
  assert.deepEqual([busy.state, busy.error], ['unknown', 'The PC is still queueing it; check again in a minute.']);
  mode('already');
  assert.equal((await json(await post({ id: '54', action: 'check' }))).body.data.state, 'queued');
  // The real check's answer when nothing was sent, extra fields and all.
  assert.deepEqual(parseReceipt('@@launch {"ok":false,"experiment":"75","launchId":"b4a05739-93bc-4166-8d0c-c4d657648fc2","error":"no receipt","retry":true,"at":"2026-12-01T20:00:00Z"}', '75'),
    { ok: false, experiment: '75', launchId: 'b4a05739-93bc-4166-8d0c-c4d657648fc2', error: 'no receipt', retry: true });
});
