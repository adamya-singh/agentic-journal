import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendHistory,
  backfillEntries,
  HISTORY_PATH,
  liveChanges,
  readHistory,
  recentMarks,
  resultHistory,
  type HistoryEntry,
} from '../results/kit/history.ts';
import { buildReport } from '../results/kit/report.ts';
import { readRuns, saveAgentOutcome, saveAppOutcome, type RunsFile } from '../results/kit/runs.ts';
import type { ResultsState } from '../results/kit/state.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'results-history-test-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const file = () => path.join(dir, HISTORY_PATH);
const entry = (at: string, outcome: HistoryEntry['outcome'] = 'passed', result = 'home.done'): HistoryEntry => ({ result, kind: 'app', at, outcome });

test('entries read back newest first, whatever order they were written in', () => {
  appendHistory(dir, [entry('2026-12-02T00:00:00.000Z'), entry('2026-12-01T00:00:00.000Z', 'broken')]);
  appendHistory(dir, [entry('2026-12-03T00:00:00.000Z')]);
  assert.deepEqual(readHistory(dir).get('home.done')!.map((e) => e.at.slice(0, 10)), ['2026-12-03', '2026-12-02', '2026-12-01']);
});

test('a missing file is an empty history, and appending creates it', () => {
  assert.equal(readHistory(dir).size, 0);
  assert.deepEqual(resultHistory(dir, 'home.done'), { entries: [], more: false });
  appendHistory(dir, [entry('2026-12-01T00:00:00.000Z')]);
  assert.equal(resultHistory(dir, 'home.done').entries.length, 1);
});

test('a torn or foreign line is skipped, and a line appended after a torn one stays whole', () => {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), `${JSON.stringify(entry('2026-12-01T00:00:00.000Z'))}\nnot json\n{"result":"x"}\n{"result":"home.done","ki`);
  appendHistory(dir, [entry('2026-12-02T00:00:00.000Z', 'broken')]);
  assert.deepEqual(readHistory(dir).get('home.done')!.map((e) => e.outcome), ['broken', 'passed']);
});

test('reading again picks up lines appended since, without losing the earlier ones', () => {
  appendHistory(dir, [entry('2026-12-01T00:00:00.000Z')]);
  assert.equal(resultHistory(dir, 'home.done').entries.length, 1);
  // A line still being written (no newline yet) waits until it is whole.
  fs.appendFileSync(file(), JSON.stringify(entry('2026-12-02T00:00:00.000Z', 'broken')).slice(0, 20));
  assert.equal(resultHistory(dir, 'home.done').entries.length, 1);
  fs.appendFileSync(file(), `${JSON.stringify(entry('2026-12-02T00:00:00.000Z', 'broken')).slice(20)}\n`);
  assert.deepEqual(resultHistory(dir, 'home.done').entries.map((e) => e.outcome), ['broken', 'passed']);
});

test('pages go back with before, and say when older ones remain', () => {
  appendHistory(dir, [1, 2, 3, 4, 5].map((day) => entry(`2026-12-0${day}T00:00:00.000Z`)));
  const first = resultHistory(dir, 'home.done', { limit: 2 });
  assert.deepEqual(first.entries.map((e) => e.at.slice(8, 10)), ['05', '04']);
  assert.equal(first.more, true);
  const last = resultHistory(dir, 'home.done', { limit: 3, before: first.entries[1].at });
  assert.deepEqual(last.entries.map((e) => e.at.slice(8, 10)), ['03', '02', '01']);
  assert.equal(last.more, false);
  assert.deepEqual(recentMarks(dir, 2)['home.done'].map((m) => m.at.slice(8, 10)), ['05', '04']);
});

test('a saved App run goes to the history always and to runs.json only when it was checked', () => {
  saveAppOutcome(dir, 'home.done', { kind: 'works', detail: '', at: '2026-12-01T00:00:00.000Z', commit: 'aaa1111' });
  saveAppOutcome(dir, 'home.done', { kind: 'not checked', detail: 'setup failed at x', at: '2026-12-02T00:00:00.000Z', commit: 'bbb2222' });
  assert.deepEqual(readRuns(dir).app['home.done'], { passed: true, detail: 'works', checkedAt: '2026-12-01T00:00:00.000Z', commit: 'aaa1111' });
  const [notChecked, passed] = resultHistory(dir, 'home.done').entries;
  assert.deepEqual(notChecked, { result: 'home.done', kind: 'app', at: '2026-12-02T00:00:00.000Z', outcome: 'not-checked', detail: 'setup failed at x', commit: 'bbb2222' });
  assert.equal(passed.detail, undefined);
});

test('a saved Agent run keeps its model, commit, seconds, tokens and scenario', () => {
  saveAgentOutcome(dir, 'tasks.worker-step', {
    kind: 'broken', detail: 'No step was recorded.', at: '2026-12-01T00:00:00.000Z', commit: 'ccc3333', model: 'm', seconds: 60, tokens: 900, scenario: 'worker',
  });
  assert.equal(readRuns(dir).agent['tasks.worker-step'][0].passed, false);
  assert.deepEqual(resultHistory(dir, 'tasks.worker-step').entries[0], {
    result: 'tasks.worker-step', kind: 'agent', at: '2026-12-01T00:00:00.000Z', outcome: 'broken', detail: 'No step was recorded.',
    commit: 'ccc3333', model: 'm', seconds: 60, tokens: 900, scenario: 'worker',
  });
});

const live = (state: ResultsState['results'][string]['live']) => ({ live: state });
const reading = (state: 'arriving' | 'not-arriving', checkedAt: string) => ({ state, detail: state, checkedAt });

test('a live result gets an entry when its state changes or first appears, and none while it stays', () => {
  const before: ResultsState = { version: 1, results: { 'a.same': live(reading('arriving', 't0')), 'a.flip': live(reading('arriving', 't0')) } };
  const after: ResultsState = {
    version: 1,
    results: { 'a.same': live(reading('arriving', 't1')), 'a.flip': live(reading('not-arriving', 't1')), 'a.new': live(reading('arriving', 't1')) },
  };
  assert.deepEqual(liveChanges(before, after).map((e) => `${e.result} ${e.outcome}`), ['a.flip not-arriving', 'a.new arriving']);
});

test('the backfill copies runs.json and state.json once, and adds nothing the second time', () => {
  const runs: RunsFile = {
    version: 1,
    app: { 'home.done': { passed: false, detail: 'It broke.', checkedAt: '2026-12-01T00:00:00.000Z', commit: 'aaa1111' } },
    agent: { 'tasks.worker-step': [{ passed: true, detail: 'works', at: '2026-12-02T00:00:00.000Z', model: 'm', seconds: 1, tokens: 2 }] },
  };
  const state: ResultsState = { version: 1, results: { 'exp.writeup': live({ state: 'arriving', detail: 'ok', checkedAt: '2026-12-03T00:00:00.000Z', since: '2026-11-30T00:00:00.000Z' }) } };
  const first = backfillEntries(runs, state, readHistory(dir));
  assert.deepEqual(first.map((e) => `${e.result} ${e.kind} ${e.outcome} ${e.at.slice(0, 10)}`), [
    'exp.writeup live arriving 2026-11-30', 'home.done app broken 2026-12-01', 'tasks.worker-step agent passed 2026-12-02',
  ]);
  assert.equal(first[1].detail, 'It broke.');
  appendHistory(dir, first);
  assert.deepEqual(backfillEntries(runs, state, readHistory(dir)), []);
});

test("the report carries each result's newest marks only when it has some", () => {
  appendHistory(dir, [entry('2026-12-01T00:00:00.000Z')]);
  const areas = [{ id: 'home', title: 'Home', results: [
    { id: 'home.done', area: 'home', areaTitle: 'Home', sentence: 'Done.' },
    { id: 'home.capture', area: 'home', areaTitle: 'Home', sentence: 'Capture.' },
  ] }];
  const report = buildReport(areas, { version: 1, results: {} }, new Date(), { version: 1, app: {}, agent: {} }, recentMarks(dir, 10));
  assert.deepEqual(report.areas[0].results[0].recent, [{ at: '2026-12-01T00:00:00.000Z', kind: 'app', outcome: 'passed' }]);
  assert.equal('recent' in report.areas[0].results[1], false);
});
