// A new result waits on him: when an experiment stops running and gets its outcome it is marked "New result" (the
// store), sits with what needs him on the sky (lib/experiments/sunrise.ts) and says so in the box on the sky, on its
// card under the horizon and at the top of its write-up (ReviewMark.tsx, ExperimentHistory.tsx), until he marks it
// reviewed. REVIEW_UI_SNAPSHOT=<file> also writes those as one page, for looking at in a browser.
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
import { needsReview, type Experiment } from '../src/lib/experiments/types.ts';
import { EXPERIMENTS_CSS, HUES, STATUS_COLOURS } from '../src/components/experiments/experiments-css.ts';
import { SUNRISE_CSS } from '../src/components/sunrise/sunrise-css.ts';
import { ExperimentError, addExperiment, readStore, reviewExperiment, updateExperiment } from '../src/lib/experiments/store.ts';
import { experimentsView, skyRings } from '../src/lib/experiments/sunrise.ts';
import * as route from '../src/app/api/experiments/route.ts';

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-review-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const T0 = new Date('2026-12-03T10:00:00Z'), T1 = new Date('2026-12-03T12:00:00Z'), T2 = new Date('2026-12-03T15:00:00Z');
const one = (id: string) => readStore().experiments.find((e) => e.id === id)!;
/** A running experiment after the seed's 53. */
const running = (question = 'Does the longer run help?') => addExperiment({ question, status: 'running', direction: 'main' }, '2026-12-01').id;

test('a result is new when the experiment stops running and gets its outcome, until he marks it reviewed', () => {
  const id = running();
  assert.equal(needsReview(one(id)), false);
  // Results from before this was kept are not new: nothing in the seed waits on him.
  assert.equal(readStore().experiments.some(needsReview), false);
  updateExperiment(id, { answer: 'Half way.' }, { now: T0 });               // still running: nothing to review
  assert.equal(needsReview(one(id)), false);
  updateExperiment(id, { status: 'worked', answer: 'Yes: 81 % against 64 %.' }, { now: T0 });
  assert.deepEqual([needsReview(one(id)), one(id).resultAt, one(id).reviewedAt], [true, T0.toISOString(), undefined]);
  updateExperiment(id, { notes: 'Look at seed 202.' }, { now: T1 });         // other changes leave it waiting
  updateExperiment(id, { status: 'mixed' }, { now: T1 });                    // so does a second thought about the outcome
  assert.deepEqual([needsReview(one(id)), one(id).resultAt], [true, T0.toISOString()]);
  reviewExperiment(id, true, T1);
  assert.deepEqual([needsReview(one(id)), one(id).reviewedAt], [false, T1.toISOString()]);
  // Put back to wait: by him, or by whoever found something new in it.
  reviewExperiment(id, false, T2);
  assert.deepEqual([needsReview(one(id)), one(id).resultAt, one(id).reviewedAt], [true, T2.toISOString(), undefined]);
});

test('an outcome he set himself is not new to him; a rerun has no result to review', () => {
  const id = running();
  updateExperiment(id, { status: 'failed' }, { now: T0, seen: true });
  assert.deepEqual([needsReview(one(id)), one(id).reviewedAt], [false, T0.toISOString()]);
  updateExperiment(id, { status: 'running' }, { now: T1 });
  assert.deepEqual([one(id).resultAt, one(id).reviewedAt], [undefined, undefined]);
  assert.throws(() => reviewExperiment(id, true, T1), (e: unknown) => e instanceof ExperimentError && /has no result to review: it is running/.test(e.message));
  assert.throws(() => reviewExperiment('999', true, T1), (e: unknown) => e instanceof ExperimentError && e.status === 404);
  // An old result can be marked reviewed, and then says when.
  reviewExperiment('36', true, T2);
  assert.deepEqual([one('36').resultAt, one('36').reviewedAt], [T2.toISOString(), T2.toISOString()]);
});

test('a new result sits with what needs him on the sky, and its form says so', () => {
  const id = running();
  assert.equal(skyRings(readStore())[id], 0);
  updateExperiment(id, { status: 'finding', answer: 'The gap is the camera.' }, { now: T0 });
  assert.equal(skyRings(readStore())[id], 1);
  const view = experimentsView(readStore(), T1);
  assert.equal(view.sunrise.forms[`exp-${id}`]!.next, 'New result');
  reviewExperiment(id, true, T1);
  const after = experimentsView(readStore(), T1);
  assert.equal(after.sunrise.forms[`exp-${id}`]!.next, 'The gap is the camera.');
  assert.notEqual(after.sky[id], 1);
});

test('the route: review marks it, update with seen does not flag it, and a wrong body is refused', async () => {
  const post = async (body: unknown) => { const r = await route.POST(new Request('http://x/api/experiments', { method: 'POST', body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
  const id = running();
  assert.equal(needsReview((await post({ op: 'update', id, patch: { status: 'worked' } })).body.experiment), true);
  assert.equal((await post({ op: 'review', id })).status, 400);
  assert.equal(needsReview((await post({ op: 'review', id, reviewed: true })).body.experiment), false);
  const other = running('And with two cameras?');
  assert.equal(needsReview((await post({ op: 'update', id: other, patch: { status: 'failed' }, seen: true })).body.experiment), false);
});

// ---- As it is drawn

const require = createRequire(import.meta.url);
function load(file: string, stubs: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(fs.readFileSync(new URL(`../src/components/experiments/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('require', 'exports', code)((name: string) => (name in stubs ? stubs[name] : require(name)), exports);
  return exports;
}
const css = { HUES, STATUS_COLOURS };
const SceneCanvas = () => React.createElement('canvas');
const queue = load('GpuQueue.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas } });
const mark = load('ReviewMark.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './GpuQueue': queue });
const ReviewBox = mark.ReviewBox as React.ComponentType<Record<string, unknown>>, ReviewBar = mark.ReviewBar as React.ComponentType<Record<string, unknown>>;
const History = load('ExperimentHistory.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas } }).ExperimentHistory as React.ComponentType<Record<string, unknown>>;
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const show = (component: React.ComponentType<Record<string, unknown>>, props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(component, props));

/** Two results in, one of them the newer; a third reviewed. */
function three(): [string, string, string] {
  const a = running('Does the longer run help?'), b = running('Is the gap the camera?'), c = running('Does a wider backbone help?');
  updateExperiment(a, { status: 'worked', answer: 'Yes.' }, { now: T0 });
  updateExperiment(b, { status: 'finding', answer: 'It is.' }, { now: T1 });
  updateExperiment(c, { status: 'failed', answer: 'No.' }, { now: T0 });
  reviewExperiment(c, true, T1);
  return [a, b, c];
}

test('the box on the sky lists the results he has not reviewed, the newest first; with none there is no box', () => {
  assert.equal(show(ReviewBox, { view: experimentsView(readStore(), T2), onOpen: () => {} }), '');
  const [a, b] = three();
  const box = show(ReviewBox, { view: experimentsView(readStore(), T2), onOpen: () => {} });
  assert.equal(words(box), `New results · 2 ${b} Is the gap the camera? Finding ${a} Does the longer run help? Worked`);
  reviewExperiment(b, true, T2);
  assert.match(words(show(ReviewBox, { view: experimentsView(readStore(), T2), onOpen: () => {} })), /^New result \d+ Does the longer run help\? Worked$/);
});

test('the bar at the top of the write-up: the button while it is new, one quiet line once reviewed, nothing for an old result', () => {
  const [a, , c] = three();
  const bar = (id: string) => show(ReviewBar, { experiment: one(id), onChange: async () => {}, now: T2.getTime() });
  assert.equal(words(bar(a)), 'New result · Worked · came in 5 h ago Mark reviewed');
  assert.match(bar(a), /<button [^>]*class="xw-b go"[^>]*>Mark reviewed<\/button>/);
  assert.match(words(bar(c)), /^Reviewed Dec 3 · Mark as new again$/);
  assert.equal(bar('36'), '');
  updateExperiment(a, { status: 'running' });
  assert.equal(bar(a), '');
});

test('under the horizon a new result is lit and tagged, and can be filtered to while there are some', () => {
  const quiet = show(History, { view: experimentsView(readStore(), T2), onOpen: () => {}, onChange: async () => {} });
  assert.doesNotMatch(quiet, /New results|new result/);
  const [a, , c] = three();
  const html = show(History, { view: experimentsView(readStore(), T2), onOpen: () => {}, onChange: async () => {} });
  assert.match(html, new RegExp(`class="xh-card fresh"[^>]*aria-label="Experiment ${a}, [^"]*Worked, new result: `));
  assert.match(html, new RegExp(`class="xh-card"[^>]*aria-label="Experiment ${c}, [^"]*Didn't work: `.replace("'", '&#x27;')));
  assert.equal((html.match(/class="xh-flag new"/g) ?? []).length, 2);
  assert.match(words(html), /New results 2 Needs follow-up/);
});

test('a snapshot page of the mark everywhere it shows, when asked for', { skip: !process.env.REVIEW_UI_SNAPSHOT }, () => {
  const [a, , c] = three();
  updateExperiment(a, { flagged: true });
  const view = experimentsView(readStore(), T2);
  const pane = (e: Experiment) => `<div class="xp"><div class="xp-in"><div class="xp-top"><b>${e.id}</b><span>${e.day}</span><span class="xp-st" style="--s:${STATUS_COLOURS[e.status]}">${types.STATUS_WORDS[e.status]}</span>${needsReview(e) ? '<span class="xp-new"><i></i>New result</span>' : ''}</div></div></div>`;
  const sheet = (id: string) => `<div class="pane">${pane(one(id))}<div class="xw">${show(ReviewBar, { experiment: one(id), onChange: async () => {}, now: T2.getTime() })}<div class="xw-status"><b>Finished</b><span>10 of 10 jobs · analysis ran</span></div><p>The write-up starts here.</p></div></div>`;
  fs.writeFileSync(process.env.REVIEW_UI_SNAPSHOT!, `<!doctype html><meta charset="utf-8"><title>New result</title>
<style>:root{--font-geist-sans:system-ui;--font-geist-mono:ui-monospace;--font-instrument-serif:Georgia;--serif:Georgia,serif;--sans:system-ui,sans-serif;--mono:ui-monospace,monospace}body{margin:0;background:#faf7f2;font-family:system-ui,sans-serif}
.sr-sky{position:relative;height:330px!important;background:radial-gradient(90% 70% at 50% 100%,#3a2314,#0a0d18 60%,#05070d)!important}
.demo{position:absolute;left:120px;top:150px;width:150px;height:96px;border-radius:14px;background:#0d1626;border:1px solid rgba(255,255,255,.16);color:#f3efe7;font:12px system-ui;padding:10px;box-sizing:border-box}
.pane{max-width:760px;margin:18px auto;padding:16px 20px;background:#fff;border-radius:14px;display:grid;gap:12px}.dark .pane{background:#15110e}
h2{font:600 12px ui-monospace,monospace;color:#c77d3a;margin:26px 20px 0;text-transform:uppercase;letter-spacing:.08em}
${SUNRISE_CSS}${EXPERIMENTS_CSS}.xh-head{display:none}.xh{max-height:520px;overflow:hidden}</style>
<h2>On the sky: the box, and the light on its form</h2>
<section class="sr-hero"><div class="sr-sky ready"><div class="thing lv1 demo" data-id="exp-${a}" data-fresh="1">${a} · Does the longer run help?<br><small>New result</small></div>
<div class="sr-cap"><button type="button" class="xs-add">+ Experiment</button>${show(ReviewBox, { view, onOpen: () => {} })}</div></div></section>
<h2>In its workspace: new</h2>${sheet(a)}<h2>In its workspace: reviewed</h2>${sheet(c)}
<h2>In its workspace, dark</h2><div class="dark" style="background:#0b0807;padding:1px 0 18px">${sheet(a)}</div>
<h2>Under the horizon</h2>${show(History, { view, onOpen: () => {}, onChange: async () => {} })}`);
});
