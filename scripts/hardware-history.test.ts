import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Set before the store is imported so nothing can capture the real data dir.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-hardware-'));
process.env.BACKEND_DATA_DIR = path.join(root, 'data');

const history = await import('../src/lib/hardware/history.ts');
const machine = await import('../src/lib/hardware/machine.ts');
const { clockTicks } = await import('../src/lib/experiments/chart-view.ts');
type Line = import('../src/lib/hardware/history.ts').Line;

after(() => rmSync(root, { recursive: true, force: true }));

const put = (file: string, text: string) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
const reading = (t: number, over: Partial<import('../src/lib/hardware/machine.ts').MachineReading> = {}) =>
  ({ t, up: 1000 + t, cpu: 60, gpu: null, disk: null, load: 1, mem: 4000, turbo: false, use: {}, ...over });

describe('reading the machine', () => {
  test('heat comes from the drivers that are there, and a missing sensor is null', () => {
    const sys = path.join(root, 'sys-a');
    put(path.join(sys, 'class/hwmon/hwmon0/name'), 'nvme\n'); put(path.join(sys, 'class/hwmon/hwmon0/temp1_input'), '53850\n');
    put(path.join(sys, 'class/hwmon/hwmon1/name'), 'coretemp\n'); put(path.join(sys, 'class/hwmon/hwmon1/temp1_input'), '71000\n');
    put(path.join(sys, 'class/hwmon/hwmon2/name'), 'BAT1\n');
    assert.deepEqual(machine.readHeat(sys), { cpu: 71, gpu: null, disk: 53.9 });
    assert.deepEqual(machine.readHeat(path.join(root, 'no-such-sys')), { cpu: null, gpu: null, disk: null });
  });
  test('turbo is read from the kernel switch or from Intel\'s, which is its opposite', () => {
    const amd = path.join(root, 'sys-amd'), intel = path.join(root, 'sys-intel');
    put(path.join(amd, 'devices/system/cpu/cpufreq/boost'), '0\n');
    put(path.join(intel, 'devices/system/cpu/intel_pstate/no_turbo'), '0\n');
    assert.equal(machine.readTurbo(amd), false);
    assert.equal(machine.readTurbo(intel), true);
    assert.equal(machine.readTurbo(path.join(root, 'no-such-sys')), null);
  });
  test('every service\'s processor time is read, a person\'s services too, containers as one', () => {
    const cg = path.join(root, 'cgroup');
    put(path.join(cg, 'system.slice/journal.service/cpu.stat'), 'usage_usec 12500000\nuser_usec 1\n');
    put(path.join(cg, 'system.slice/docker-aaa.scope/cpu.stat'), 'usage_usec 2000000\n');
    put(path.join(cg, 'system.slice/docker-bbb.scope/cpu.stat'), 'usage_usec 3000000\n');
    put(path.join(cg, 'user.slice/user-1000.slice/user@1000.service/app.slice/gateway.service/cpu.stat'), 'usage_usec 7000000\n');
    assert.deepEqual(machine.readUse(cg), { journal: 12.5, containers: 5, gateway: 7 });
  });
});

describe('the machine\'s history', () => {
  test('a line says what each service used since the reading before', () => {
    const line = history.lineOf(reading(120, { use: { a: 14, b: 3, c: 100.1, fresh: 50 } }), { a: 10, b: 9, c: 100 });
    // a used 4 s; b restarted (its total fell), so its use is its new total; c used too little to keep; fresh has no reading before.
    assert.deepEqual(line[8], { a: 4, b: 3 });
    assert.deepEqual(history.lineOf(reading(60, { use: { a: 10 } }), null)[8], {});
  });
  test('a machine that was off for a while and a switched turbo are events; a quick restart is not', () => {
    const lines: Line[] = [
      [1000, 5000, 60, null, null, 1, 1, 1, {}],
      [1060, 30, 60, null, null, 1, 1, 1, {}],      // restarted 30 s before: started at 1030, 30 s after the reading before
      [2000, 970, 60, null, null, 1, 1, 0, {}],     // turbo switched off
      [3000, 100, 60, null, null, 1, 1, 0, {}],     // started at 2900: off for 900 s
    ];
    assert.deepEqual(history.eventsOf(lines), [{ x: 2000, label: 'turbo off' }, { x: 2000, label: 'off 15 min' }]);
  });
  test('readings are kept by day and come back as the hottest and the average of each stretch, with what ran', () => {
    const base = Math.floor(Date.parse('2099-03-01T12:00:00Z') / 1000);
    let before: Record<string, number> | null = null;
    const heats = [50, 70, 90, 60, 62];
    heats.forEach((cpu, i) => {
      const use = { journal: 10 + i * 30, quiet: 5 };   // journal uses 30 s of processor a minute
      history.appendReading(reading(base + i * 60, { cpu, use }), before);
      before = use;
    });
    history.keepRun({ job: 'j1', at: (base + 30) * 1000, durationMs: 90_000, ok: true });
    history.keepRun({ job: 'j1', at: (base + 200) * 1000, durationMs: 20_000, ok: false });
    history.keepRun({ job: 'gone', at: (base + 10) * 1000, durationMs: 5_000, ok: true });
    const view = history.hardwareHistory('d1', new Map([['j1', 'Job One']]), (base + 300) * 1000);
    // base is on a five-minute line, so the five readings share one stretch.
    assert.deepEqual(view.peak, [[base + 150, 90]]);
    assert.deepEqual(view.average, [[base + 150, 66.4]]);
    assert.equal(view.since, base);
    assert.deepEqual(view.services, [{ name: 'journal', cells: [[base, 0.4]], top: 0.4 }]);
    assert.deepEqual(view.jobs.map((j) => [j.name, j.seconds, j.runs]), [
      ['Job One', 110, [[base + 30, 90, 1], [base + 200, 20, 0]]],
      ['A job no longer scheduled', 5, [[base + 10, 5, 1]]],
    ]);
    assert.equal(history.peakSince(base, (base + 300) * 1000), 90);
  });
  test('this machine\'s marks are read when it has some', () => {
    assert.deepEqual(history.machineMarks(), []);
    put(path.join(process.env.BACKEND_DATA_DIR!, 'hardware/machine.json'), JSON.stringify({ marks: [{ y: 105, label: 'limit' }, { y: 88, label: 'slows' }, { y: 'x' }] }));
    assert.deepEqual(history.machineMarks(), [{ y: 88, label: 'slows' }, { y: 105, label: 'limit' }]);
  });
});

describe('a clock axis', () => {
  test('a day gets a few ticks on round local hours, the day named at midnight', () => {
    const noon = new Date(2099, 2, 1, 12, 0, 0).getTime() / 1000;
    const ticks = clockTicks(noon - 86_400, noon);
    assert.ok(ticks.length >= 3 && ticks.length <= 7);
    for (const tick of ticks) { const d = new Date(tick.v * 1000); assert.equal(d.getMinutes(), 0); assert.equal(d.getHours() % 6, 0); }
    assert.ok(ticks.some((tick) => tick.label === 'Mar 1'));
    assert.ok(ticks.some((tick) => tick.label === '06:00'));
  });
  test('a month gets days', () => {
    const noon = new Date(2099, 2, 31, 12, 0, 0).getTime() / 1000;
    const ticks = clockTicks(noon - 30 * 86_400, noon);
    assert.ok(ticks.length >= 3 && ticks.length <= 7);
    assert.ok(ticks.every((tick) => /^[A-Z][a-z]{2} \d+$/.test(tick.label)));
  });
});
