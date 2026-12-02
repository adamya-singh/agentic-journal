// The Planned box of the Experiments page: which experiments are in it and in what order (lib/experiments/sunrise.ts),
// and what it shows shut, open and with nothing planned (src/components/experiments/PlannedBox.tsx).
// PLANNED_UI_SNAPSHOT=<folder> also writes the box as pages, shut and open, light and dark, wide and phone, with the
// Experiments page's own styles, for looking at in a browser.
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as types from '../src/lib/experiments/types.ts';
import { EXPERIMENTS_CSS } from '../src/components/experiments/experiments-css.ts';
import { SUNRISE_CSS } from '../src/components/sunrise/sunrise-css.ts';
import { addExperiment, readStore, updateExperiment } from '../src/lib/experiments/store.ts';
import { experimentsView, placedStatus, plannedBox, skyRings } from '../src/lib/experiments/sunrise.ts';
import { planReadiness, writeLaunchPlan, type LaunchPlan } from '../src/lib/experiments/launches.ts';
import type { Experiment, ExperimentsView } from '../src/lib/experiments/types.ts';

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-planned-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const plan = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'experiment-launch', 'plan75.json'), 'utf8')) as LaunchPlan;
const failed = { ...plan, rehearsal: { ...plan.rehearsal, ok: false } };
const NOW = new Date('2026-12-02T12:00:00Z');
/** Five planned experiments after the seed's 53: 54 to 58, written down in order. */
function five(): string[] {
  return ['one', 'two', 'three', 'four', 'five'].map((word) => addExperiment({ question: `Planned question ${word}?`, status: 'planned', direction: 'main' }, '2026-12-01').id);
}

test('the box holds what is planned and not ready, by number, and none of it is on the sky', () => {
  const ids = five();
  assert.deepEqual(ids, ['54', '55', '56', '57', '58']);
  updateExperiment('56', { when: '2026-11-01' });   // an older day does not move it: they are planned in order of number
  const view = experimentsView(readStore(), NOW, planReadiness());
  assert.deepEqual(view.planned, ids.map((id) => ({ id, hint: '' })));
  assert.deepEqual(view.planned.slice(0, types.PLANNED_SHOWN).map((p) => p.id), ['54', '55', '56']);
  for (const id of ids) assert.equal(view.sky[id], undefined);
  // They are in the record all the same, as planned, with a form to open.
  assert.equal(view.experiments.filter((e) => e.status === 'planned').length, 5);
  assert.equal(view.sunrise.forms['exp-54']!.next, 'Planned');
  assert.equal(view.sunrise.horizon.items.some((item) => ids.includes(item.id.slice(4))), false);
  // The direction's latest result on the sky is a result, not a plan.
  assert.equal(view.sky['48'], 2);
});

test('one whose rehearsal passed is ready: out of the box and on the sky, still not running', () => {
  five();
  writeLaunchPlan('55', plan, NOW);
  assert.equal(readStore().experiments.find((e) => e.id === '55')!.status, 'ready');
  assert.deepEqual(planReadiness(), { 55: 'ok' });
  const view = experimentsView(readStore(), NOW, planReadiness());
  assert.deepEqual(view.planned.map((p) => p.id), ['54', '56', '57', '58']);
  assert.equal(view.sky['55'], 1);
  const form = view.sunrise.forms['exp-55']!;
  assert.equal(form.next, 'Ready to queue');
  assert.equal(form.filling, false);
  assert.doesNotMatch(`${form.kind} ${form.next} ${form.say.join(' ')}`, /running/i);
});

test('one marked ready whose plan can not be sent goes back in the box, in its place, and says why', () => {
  five();
  writeLaunchPlan('56', plan, NOW);
  writeLaunchPlan('56', failed, NOW);               // rehearsed again, and it did not pass
  writeLaunchPlan('54', { ...plan, rehearsal: { ...plan.rehearsal, sha256: '' } }, NOW);   // a plan nobody rehearsed
  writeLaunchPlan('58', plan, NOW);
  writeLaunchPlan('58', null, NOW);                 // its plan was taken away: still marked ready, with nothing to send
  const store = readStore(), plans = planReadiness();
  assert.deepEqual(plans, { 54: 'blocked', 56: 'blocked' });
  assert.equal(store.experiments.find((e) => e.id === '56')!.status, 'ready');
  assert.deepEqual(plannedBox(store, plans), [
    { id: '54', hint: 'needs a rehearsal' }, { id: '55', hint: '' }, { id: '56', hint: 'needs a rehearsal' }, { id: '57', hint: '' }, { id: '58', hint: 'no launch plan' },
  ]);
  const view = experimentsView(store, NOW, plans);
  assert.equal(view.sky['56'], undefined);
  assert.equal(view.sunrise.forms['exp-56']!.next, 'Planned');
  // A planned one with a plan that failed its rehearsal says so too.
  writeLaunchPlan('57', failed, NOW);
  updateExperiment('57', { status: 'planned' });
  assert.equal(plannedBox(readStore(), planReadiness()).find((p) => p.id === '57')!.hint, 'needs a rehearsal');
});

test('when the launches are not known, the status is believed; running and finished ones are never in the box', () => {
  five();
  updateExperiment('57', { status: 'ready' });
  const store = readStore();
  assert.equal(placedStatus(store.experiments.find((e) => e.id === '57')!), 'ready');
  assert.deepEqual(plannedBox(store).map((p) => p.id), ['54', '55', '56', '58']);
  assert.equal(skyRings(store)['57'], 1);
  assert.equal(plannedBox(store, {}).some((p) => p.id === '51'), false);   // 51 is running
  updateExperiment('54', { status: 'running' });
  assert.deepEqual(plannedBox(readStore(), {}).map((p) => p.id), ['55', '56', '57', '58']);
});

// ---- The box as it is drawn

const require = createRequire(import.meta.url);
function load(file: string, stubs: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(fs.readFileSync(new URL(`../src/components/experiments/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('require', 'exports', code)((name: string) => (name in stubs ? stubs[name] : require(name)), exports);
  return exports;
}
const PlannedBox = load('PlannedBox.tsx', { '@/lib/experiments/types': types }).PlannedBox as React.ComponentType<Record<string, unknown>>;

// The planned and ready experiments of the real record on Dec 2 2026; here 75's rehearsal is taken to be out of date.
const real = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'experiment-planned', 'planned.json'), 'utf8')) as Pick<Experiment, 'id' | 'status' | 'question'>[];
function boxView(experiments = real, plans: types.PlanReadiness = { 75: 'blocked' }): Pick<ExperimentsView, 'planned' | 'experiments'> {
  const store = { version: 1 as const, project: 'p', directions: [], experiments: experiments.map((e) => ({ ...e, when: '2026-11-29', order: 0 }) as Experiment) };
  return { experiments: store.experiments, planned: plannedBox(store, plans) };
}
const render = (view: Pick<ExperimentsView, 'planned' | 'experiments'>, startOpen = false) => renderToStaticMarkup(React.createElement(PlannedBox, { view, onOpen: () => {}, startOpen }));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('shut, the box shows its count, the three next to do and how many more', () => {
  const html = render(boxView());
  assert.match(words(html), /^Planned · 13 64 CNN policies: .+ 65 ACT policies: .+ 66 Can one pi0\.5 .+ \+10 more$/);
  assert.equal((html.match(/class="xb-row"/g) ?? []).length, 3);
  assert.match(html, /<button type="button" class="xb-head" aria-expanded="false" aria-controls="[^"]+"/);
  assert.match(html, /<ul id="[^"]+" class="xb-list"/);
  assert.doesNotMatch(html, /—/);
  // Three or fewer: no "more" line.
  assert.doesNotMatch(render(boxView(real.slice(0, 3))), /more/);
  assert.match(words(render(boxView(real.slice(0, 4)))), /\+1 more$/);
});

test('open, the box shows every planned experiment in order, with what each waits on', () => {
  const html = render(boxView(), true);
  assert.match(html, /class="xb open"/);
  assert.match(html, /aria-expanded="true"/);
  const ids = [...html.matchAll(/class="xb-row"[^>]*><b>(\d+)<\/b>/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['64', '65', '66', '67', '68', '69', '71', '72', '73', '74', '75', '76', '77']);
  assert.doesNotMatch(words(html), /more$/);
  assert.match(html, /<b>75<\/b><span class="xb-q">[^<]+<\/span><em>needs a rehearsal<\/em>/);
  assert.equal((html.match(/<em>/g) ?? []).length, 1);
  assert.doesNotMatch(words(html), /running|Ready to queue/i);
  // With 75's rehearsal passed it is ready, and not in the box.
  const ready = render(boxView(real, { 75: 'ok' }), true);
  assert.match(words(ready), /^Planned · 12 /);
  assert.doesNotMatch(ready, /<b>75<\/b>/);
});

test('with nothing planned there is no box', () => {
  assert.equal(render(boxView([])), '');
  assert.equal(render(boxView(real.filter((e) => e.id === '75'), { 75: 'ok' }), true), '');
});

test('snapshot pages of the box, when asked for', { skip: !process.env.PLANNED_UI_SNAPSHOT }, () => {
  const out = process.env.PLANNED_UI_SNAPSHOT!;
  fs.mkdirSync(out, { recursive: true });
  for (const open of [false, true]) for (const dark of [false, true]) for (const narrow of [false, true]) {
    // The sky is the same night in both themes; the page around it is what changes.
    fs.writeFileSync(path.join(out, `planned-${open ? 'open' : 'shut'}-${dark ? 'dark' : 'light'}-${narrow ? 390 : 1280}.html`), `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Planned box</title>
<style>:root{--font-geist-sans:system-ui;--font-geist-mono:ui-monospace;--font-instrument-serif:Georgia}body{margin:0;background:${dark ? '#12100e' : '#faf7f2'};color:${dark ? '#f3efe7' : '#22130a'};font-family:system-ui,sans-serif}
header{height:48px;display:flex;align-items:center;padding:0 16px;font-weight:600;border-bottom:1px solid rgba(128,128,128,.25)}
.sr-say h1{margin:0;font:400 34px/1.05 Georgia,serif;color:#f3efe7}.sr-say p{margin:6px 0 0;font:12px ui-monospace,monospace;color:#a9b4c4}.sr-say{max-width:none}
.sr-sky{height:${narrow ? 620 : 700}px!important;background:radial-gradient(90% 70% at 50% 100%,#3a2314,#0a0d18 60%,#05070d)!important}
${SUNRISE_CSS}${EXPERIMENTS_CSS}</style>
<body class="${dark ? 'dark' : ''}"><header>Experiments</header>
<section class="sr-hero"><div class="sr-sky ready${narrow ? ' narrow' : ''}">
<div class="sr-say"><h1>Experiments in play.</h1><p>SO-ARM-101 · 77 experiments · 3 running</p></div>
<div class="sr-cap"${narrow ? ' style="top:106px"' : ''}><button type="button" class="xs-add">+ Experiment</button>${render(boxView(), open)}</div>
</div></section>`);
  }
});
