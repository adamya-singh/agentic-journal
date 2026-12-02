// The launch panel (src/components/experiments/LaunchPanel.tsx's LaunchCard), rendered for each state it can show, with
// experiment 75's real plan (scripts/fixtures/experiment-launch/plan75.json). LAUNCH_UI_SNAPSHOT=<file> also writes
// every state into one page, light and dark, with the Experiments page's own styles, for looking at in a browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as types from '../src/lib/experiments/types.ts';
import { EXPERIMENTS_CSS, HUES } from '../src/components/experiments/experiments-css.ts';
import { buildCharts, planSha, type LaunchPlan, type MonitorView } from '../src/lib/experiments/launches.ts';
import type { Writeup } from '../src/lib/experiments/types.ts';

// The components, transpiled as the job-cancellation test does, without changing the repository's loader.
const require = createRequire(import.meta.url);
function load(file: string, stubs: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(fs.readFileSync(new URL(`../src/components/experiments/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('require', 'exports', code)((name: string) => (name in stubs ? stubs[name] : require(name)), exports);
  return exports;
}
const post = load('ExperimentPost.tsx', { 'react-markdown': () => null, 'remark-gfm': {}, '@/lib/experiments/types': types });
const queue = load('GpuQueue.tsx', { './experiments-css': { HUES }, './SceneCanvas': { SceneCanvas: () => null } });
const panel = load('LaunchPanel.tsx', { './ExperimentPost': post, './GpuQueue': queue });
const LaunchCard = panel.LaunchCard as React.ComponentType<Record<string, unknown>>;

const NOW = Date.parse('2026-12-01T20:00:00Z');
const plan = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'experiment-launch', 'plan75.json'), 'utf8')) as LaunchPlan;
const node = (over: Record<string, unknown>) => ({
  key: 'jobs-460-469', experiment: '75', name: 'act heldout 20261201', analysis: 470, running: false, stages: [], stage: 0,
  jobs: { total: 11, done: 0, failed: 0 }, current: null, startedAt: null, leftSeconds: 40 * 3600, startsAt: NOW + 5 * 86_400_000, ...over,
});
const steps = Array.from({ length: 120 }, (_, i) => i * 250);
const series = ['act_s202', 'act_s101', 'act_s303'].flatMap((run, r) => [
  { run, metric: '02_generalisation/heldout_start_90', points: steps.map((s) => [s, 2e-3 * Math.exp(-s / 9000) + 3e-4 + r * 4e-5] as [number, number]) },
  { run, metric: '03_training/loss', points: steps.map((s) => [s, 0.4 * Math.exp(-s / 6000) + 0.01 * (r + 1)] as [number, number]) },
]);
function view(state: string, over: Partial<MonitorView> = {}, launch: Record<string, unknown> = {}): MonitorView {
  const sent = state === 'queued';
  return {
    launch: { plan, planSha: planSha(plan), state, launchId: '0f8fad5b-d9cb-469f-a165-70867728950e', position: 'end', sentAt: sent ? '2026-12-01T19:00:00Z' : null,
      jobs: sent ? { first: 460, last: 469, analysis: 470 } : null, error: '', retry: false, audit: [], ...launch } as MonitorView['launch'],
    blocked: '',
    queue: { ok: true, error: '', readAt: NOW, node: null, ahead: 158, startsAt: NOW + 4 * 86_400_000, nextAt: NOW + 2 * 3600_000, jobs: null },
    runs: [], charts: plan.charts.map((c) => ({ ...c, series: [] })), readAt: 0, stale: false, error: '', ...over,
  };
}
const controls = (over: Record<string, unknown> = {}) => ({
  now: NOW, live: true, onLive: () => {}, confirming: false, onConfirm: () => {}, position: 'end', onPosition: () => {}, busy: false, error: '', onAct: () => {}, ...over,
});
const render = (m: MonitorView, c = controls(), writeup: Writeup | null = null) => renderToStaticMarkup(React.createElement(LaunchCard, { m, writeup, c }));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const RUNS = [
  { name: 'act_s202', state: 'running' as const, step: 30000, steps: 40000, wandbUrl: 'https://wandb.ai/someone/so-arm101/runs/a1', updatedAt: 1 },
  { name: 'act_s101', state: 'running' as const, step: 29000, steps: 40000, wandbUrl: 'https://wandb.ai/someone/so-arm101/runs/b2', updatedAt: 1 },
  { name: 'act_s303', state: 'waiting' as const, step: 0, steps: 40000, wandbUrl: '', updatedAt: 0 },
];
const STATES: [string, MonitorView, ReturnType<typeof controls>?, Writeup?][] = [
  ['Ready', view('ready')],
  ['Ready, asking where in the queue (next)', view('ready'), controls({ confirming: true, position: 'next' })],
  ['Ready, but the rehearsal is out of date', view('ready', { blocked: 'Rehearse again: the script changed' })],
  ['Sending', view('sending')],
  ['Queued, put next', view('queued', { queue: { ...view('queued').queue, node: node({}) as never, ahead: 3, jobs: { total: 10, done: 0, failed: 0, failedLabels: [], analysis: 'waiting' } } }, { position: 'next' })],
  ['Running, nothing logged yet', view('queued', { runs: RUNS.map((r) => ({ ...r, state: 'waiting' as const })), readAt: NOW - 20_000,
    queue: { ...view('queued').queue, node: node({ running: true, current: { id: 461, label: 'aht-train-s202', startedAt: NOW - 600_000, leftSeconds: 3600 }, leftSeconds: 26 * 3600 }) as never, ahead: 0, jobs: { total: 10, done: 1, failed: 0, failedLabels: [], analysis: 'waiting' } } })],
  ['Running, with charts and a failed job', view('queued', { runs: RUNS, readAt: NOW - 20_000, charts: buildCharts(plan.charts, series),
    queue: { ...view('queued').queue, node: node({ running: true, current: { id: 471, label: 'aht-train-s202', startedAt: NOW - 600_000, leftSeconds: 3600 }, leftSeconds: 26 * 3600 }) as never, ahead: 0, jobs: { total: 10, done: 4, failed: 2, failedLabels: ['aht-train-s404', 'aht-cells-s404'], analysis: 'waiting' } } })],
  ['Stale charts', view('queued', { runs: RUNS, readAt: NOW - 600_000, stale: true, error: 'win11 did not answer.', charts: buildCharts(plan.charts, series),
    queue: { ...view('queued').queue, ok: false, error: 'win11 did not answer.' } })],
  ['Not queued, may try again', view('failed', {}, { error: 'tsp is not running', retry: true })],
  ['Not queued, something may be queued', view('failed', {}, { error: 'The queue script failed after queueing 3 jobs. Something may already be queued (jobs 460-462): look at tsp -l on the PC before sending it again.', retry: false })],
  ['Answer lost', view('unknown', {}, { error: "Sent, but the PC's answer was lost. It did not answer in time." })],
  ['Still queueing on the PC', view('unknown', {}, { error: 'The queue script is still running after 100 s. It will finish on its own and write its receipt; check again in a minute.' })],
  ['Finished, written up', view('queued', { runs: RUNS, readAt: NOW - 20_000, charts: buildCharts(plan.charts, series), queue: { ...view('queued').queue, jobs: { total: 10, done: 10, failed: 0, failedLabels: [], analysis: 'done' } } }),
    controls(), { post: { title: 't', tldr: '', sections: [] } } as unknown as Writeup],
];

test('each state of the panel says what is true, in the words of the design', () => {
  const said = (i: number) => words(render(STATES[i]![1], STATES[i]![2] ?? controls(), STATES[i]![3] ?? null));
  assert.match(said(0), /READY TO QUEUE|Ready to queue/);
  assert.match(said(0), /10 jobs · about 14 GPU hours/);
  assert.match(said(0), /Rehearsed Dec 1 \d\d:\d\d: 35 of 35 checks passed\./);
  assert.match(said(0), /Send all 10 jobs to the queue/);
  assert.match(said(1), /Queue 10 jobs on the PC\? They go next, after the job running now, and should start about (\w+ )?\d\d:\d\d\. This runs simulation_code\/\S+ once\./);
  assert.match(render(STATES[2]![1]), /disabled=""[^>]*>Send all 10 jobs/);
  assert.match(said(2), /Rehearse again: the script changed\./);
  assert.match(said(3), /Sending to the PC…/);
  assert.match(said(4), /Queued jobs 460–469 · put next in line · 3 ahead · starts about \w+/);
  assert.match(said(5), /Running job 461 \(train s202\) · 1 of 10 done · about 26 h left/);
  assert.match(said(5), /No run has logged yet; charts appear with the first one\./);
  assert.match(said(5), /Updated 20 s ago · Pause/);
  const charts = render(STATES[6]![1]);
  assert.equal((charts.match(/<svg /g) ?? []).length, 2);   // two charts have points; the other three wait for theirs
  assert.equal((charts.match(/No points yet\./g) ?? []).length, 3);
  assert.match(words(charts), /2 jobs failed: aht-train-s404, aht-cells-s404/);
  assert.match(charts, /href="https:\/\/wandb\.ai\/someone\/so-arm101\/runs\/a1"/);
  assert.match(words(charts), /Error on placements the policy never trained on/);
  assert.match(said(7), /The PC did not answer\. These are the charts read 10 m ago\./);
  assert.match(said(8), /Not queued tsp is not running\. Nothing was sent\. Try again/);
  assert.match(said(9), /^ Stopped The queue script failed after queueing 3 jobs\./);
  assert.doesNotMatch(said(9), /Nothing was sent/);
  assert.doesNotMatch(said(9), /Try again/);
  assert.match(said(10), /Sent but the PC's answer was lost\. Check again It did not answer in time\./);
  assert.match(said(11), /Sent the PC hasn't said yet whether it is queued\. Check again The queue script is still running/);
  assert.match(render(STATES[12]![1], controls(), STATES[12]![3]), /^<details class="xw-launch fold"><summary><b>Finished<\/b> · 10 of 10 jobs · analysis ran<\/summary>/);
});

test('a snapshot page of every state, light and dark, when asked for', { skip: !process.env.LAUNCH_UI_SNAPSHOT }, () => {
  const cards = STATES.map(([name, m, c, w]) => `<h2>${name}</h2><div class="xw">${render(m, c ?? controls(), w ?? null)}</div>`).join('\n');
  const page = (dark: boolean) => `<div class="theme${dark ? ' dark' : ''}"><div class="pane">${cards}</div></div>`;
  fs.writeFileSync(process.env.LAUNCH_UI_SNAPSHOT!, `<!doctype html><meta charset="utf-8"><title>Launch panel</title>
<style>:root{--serif:Georgia,serif;--sans:system-ui,sans-serif;--mono:ui-monospace,monospace}body{margin:0;font-family:var(--sans)}
.theme{padding:20px}.theme.dark{background:#15110e}.pane{max-width:860px;margin:0 auto}.theme:not(.dark) .pane{background:#fff}
h2{font:600 12px var(--mono);color:#c77d3a;margin:36px 0 8px;text-transform:uppercase;letter-spacing:.08em}${EXPERIMENTS_CSS}</style>
<details open></details>${page(false)}${page(true)}`);
});
