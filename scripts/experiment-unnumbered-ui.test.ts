// Planned experiments have no number on the Experiments page: an experiment is given its number when it starts.
// They wait in the Planned box on the sky (PlannedBox.tsx), which opens the Planned workspace, every one of them a card
// (PlannedWorkspace.tsx); they are not on the timeline under the horizon (ExperimentHistory.tsx); and the workspace of
// one that has not started leads back to the Planned workspace (ExperimentWorkspace.tsx). Each is rendered as the page
// draws it, without Next. PLANNED_WS_SNAPSHOT=<folder> also writes the Planned sheet as pages, light and dark, wide and
// phone, with the page's own styles, for looking at in a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as types from '../src/lib/experiments/types.ts';
import { EXPERIMENTS_CSS, HUES, STATUS_COLOURS } from '../src/components/experiments/experiments-css.ts';
import { experimentsView } from '../src/lib/experiments/sunrise.ts';
import type { Experiment, ExperimentStore, ExperimentsView } from '../src/lib/experiments/types.ts';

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
const SceneCanvas = ({ label }: { label: string }) => React.createElement('canvas', { 'aria-label': label || undefined });
const naming = load('naming.ts', { '@/lib/experiments/types': types });
/**
 * The workspace a task gets is the home page's too (sunrise/TaskPane.tsx), too big to draw here: this stands in for it
 * with what the page gives it, its way back ("‹ Planned", drawn as TaskPane draws it), the head of its brief and its sheets.
 */
const TaskPane = (props: { back?: { label: string }; briefHead?: React.ReactNode; sheets?: { id: string; node: React.ReactNode }[] }) => React.createElement('div', { className: 'srp' },
  props.back ? React.createElement('button', { type: 'button', className: 'srw-ico srw-up' }, React.createElement('span', { 'aria-hidden': 'true' }, '‹'), props.back.label) : null,
  props.briefHead, ...(props.sheets ?? []).map((sheet) => React.createElement('section', { key: sheet.id }, sheet.node)));
const PlannedBox = load('PlannedBox.tsx', { '@/lib/experiments/types': types }).PlannedBox as (props: Record<string, unknown>) => React.ReactElement | null;
const History = load('ExperimentHistory.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas } }).ExperimentHistory as React.ComponentType<Record<string, unknown>>;
const planned = load('PlannedWorkspace.tsx', { '@/components/sunrise/TaskPane': { TaskPane }, '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas }, './naming': naming });
const PlannedSheet = planned.PlannedSheet as React.ComponentType<Record<string, unknown>>;
const pane = load('ExperimentPane.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas }, './scenes': { PICTURES: { stack: 'A stack' } }, './naming': naming });
const ExperimentWorkspace = load('ExperimentWorkspace.tsx', {
  '@/components/sunrise/TaskPane': { TaskPane }, '@/lib/experiments/types': types, './ExperimentPane': pane,
  './ExperimentWork': { WriteupTab: () => null, useWriteup: () => undefined },
}).ExperimentWorkspace as React.ComponentType<Record<string, unknown>>;
const show = (component: React.ComponentType<Record<string, unknown>>, props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(component, props));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** Every number an element prints whole ("<b>82</b>"), or at the start of its words ("82 · …"). */
const printedNumbers = (html: string) => [...html.matchAll(/>(\d{2,4})(?:<| · )/g)].map((m) => m[1]);

// ---- A record: four started (one started under a key of its own, 9001, and given the number 82), four planned (an
// older one still under the number it had as its key, 64; one whose launch plan failed its rehearsal), one ready to
// queue, and a direction with only planned work.
const NOW = new Date('2026-12-07T12:00:00Z');
const experiment = (id: string, patch: Partial<Experiment>): Experiment => ({
  id, when: '2026-12-01', day: 'Dec 1', order: Number(id), direction: 'act', status: 'worked', question: `Question ${id}?`, answer: '', numbers: [],
  details: '', buildsOn: [], notes: '', flagged: false, groups: [], picture: 'stack', model: '', ...patch,
});
const STORE: ExperimentStore = {
  version: 1, id: 'so-arm-101', project: 'SO-ARM-101',
  directions: [{ id: 'act', name: 'ACT on the arm', hue: 2, order: 0 }, { id: 'sim', name: 'Sim matches real', hue: 5, order: 1 }, { id: 'hand', name: 'A robot hand', hue: 7, order: 2 }],
  experiments: [
    experiment('60', { when: '2026-11-20', day: 'Nov 20', question: 'Are the joint zeros off?', answer: 'Yes, by 3 degrees.' }),
    experiment('61', { when: '2026-11-25', day: 'Nov 25', question: 'Does ACT need its VAE?', direction: 'sim', status: 'failed' }),
    experiment('63', { when: '2026-11-28', day: 'Nov 28', question: 'Which ACT settings are best?', status: 'running' }),
    experiment('9001', { number: '82', when: '2026-12-05', day: 'Dec 5', question: 'How small can ACT be?', status: 'worked', buildsOn: ['63'] }),
    experiment('64', { when: '2026-11-29', day: 'Nov 29', question: 'CNN policies: what do all our CNN results say?', status: 'planned', details: 'Write the CNN results up in one place.\nThen close the open loops.' }),
    experiment('9002', { when: '2026-12-02', day: 'Dec 2', question: 'Does training order matter?', status: 'planned', buildsOn: ['9001', '9003'], notes: 'Wait for the matched captures.\nThen run three seeds.', flagged: true }),
    experiment('9003', { when: '2026-12-03', day: 'Dec 3', question: 'Is generalization inherited?', status: 'planned', direction: 'sim' }),
    experiment('9004', { when: '2026-12-04', day: 'Dec 4', question: 'Can a hand pick up a cube?', status: 'planned', direction: 'hand' }),
    experiment('9005', { when: '2026-12-04', day: 'Dec 4', question: 'Does the retrained ACT score as before?', status: 'ready', direction: 'sim' }),
  ],
};
const VIEW: ExperimentsView = experimentsView(STORE, NOW, { 9003: 'blocked', 9005: 'ok' });
const STARTED = ['Are the joint zeros off?', 'Does ACT need its VAE?', 'Which ACT settings are best?', 'How small can ACT be?'];
const UNSTARTED = STORE.experiments.filter(types.unstarted);
const one = (id: string) => STORE.experiments.find((e) => e.id === id)!;

test('the Planned box lists the planned experiments, the first three, without numbers (each by its planned number, P2)', () => {
  const html = renderToStaticMarkup(React.createElement(PlannedBox as React.ComponentType<Record<string, unknown>>, { view: VIEW, onOpen: () => {}, onOpenAll: () => {} }));
  // The oldest first; the one whose launch plan failed its rehearsal says so.
  // The one planned before plan keys (key 64) has no planned number; the others lead with theirs, quiet.
  assert.equal(words(html), 'Planned · 4 CNN policies: what do all our CNN results say? P2 Does training order matter? P3 Is generalization inherited? needs a rehearsal +1 more');
  assert.deepEqual(printedNumbers(html), []);
  assert.doesNotMatch(html, /<b>|9002|9003|9004|>64</);
  assert.equal((html.match(/class="xb-row"/g) ?? []).length, 3);
  assert.match(html, /aria-label="Planned experiment: CNN policies: what do all our CNN results say\?"/);
});

test('pressing the Planned box\'s head, its "+N more" or the box between its lines opens the Planned workspace; a line opens that experiment', () => {
  const opened: string[] = [];
  const tree = PlannedBox({ view: VIEW, onOpen: (id: string) => opened.push(`experiment ${id}`), onOpenAll: () => opened.push('Planned workspace') })!;
  const all: React.ReactElement<Record<string, unknown>>[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!React.isValidElement(node)) return;
    all.push(node as React.ReactElement<Record<string, unknown>>);
    walk((node.props as { children?: unknown }).children);
  };
  walk(tree);
  const press = (className: string, target?: unknown) => {
    const el = all.find((e) => e.props.className === className)!;
    const current = { closest: () => null };
    (el.props.onClick as (event: unknown) => void)({ target: target ?? current, currentTarget: target ?? current });
  };
  press('xb-head');
  press('xb-more');
  const box = { closest: () => null };
  press('xb xb-planned', box);
  press('xb-row');
  assert.deepEqual(opened, ['Planned workspace', 'Planned workspace', 'Planned workspace', `experiment ${VIEW.planned[0]!.id}`]);
});

test('the timeline under the horizon shows only the started experiments and counts only them', () => {
  const html = show(History, { view: VIEW, onOpen: () => {}, onChange: async () => {} });
  const cards = [...html.matchAll(/class="xh-card[^"]*"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]!.replace(/&#x27;/g, "'"));
  assert.equal(cards.length, 4);
  for (const question of STARTED) assert.ok(cards.some((c) => c.endsWith(`: ${question}`)), question);
  for (const e of UNSTARTED) assert.ok(!html.includes(e.question), `${e.question} is not on the timeline`);
  assert.match(words(html), /^Under the horizon\. 4 experiments back to November 2026\./);
  // The lanes count what is on them; the direction with only planned work has a pill (it can go on the sky) and no lane.
  assert.deepEqual([...html.matchAll(/class="xh-name"[^>]*>([^<]+)<small>(\d+)<\/small>/g)].map((m) => [m[1], m[2]]), [['ACT on the arm', '3'], ['Sim matches real', '1']]);
  assert.match(words(html), /A robot hand 1 planned/);
  // The started one under a key of its own shows the number it was given.
  assert.match(html, /<b>82<\/b>/);
  assert.doesNotMatch(words(html), /9001/);
});

test('the Planned workspace shows a card for each planned and ready experiment, with no number but its planned number', () => {
  const html = show(PlannedSheet, { view: VIEW, onOpen: () => {}, onPlan: async () => {} });
  const cards = [...html.matchAll(/<button type="button" class="xq-card"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]!);
  assert.equal(cards.length, UNSTARTED.length);
  // The ready to queue first, then the box's own, in its order.
  assert.deepEqual(cards.map((c) => c.slice(c.indexOf(': ') + 2)), [one('9005').question, ...VIEW.planned.map((p) => one(p.id).question)]);
  assert.deepEqual(printedNumbers(html.slice(html.indexOf('xq-grid'))), []);
  assert.doesNotMatch(words(html), /\b(64|900[2-5])\b/);
  // What a card says: its direction, the question, the first lines of its details, what it builds on (by number, or by
  // question when that has none), his note's first line, and tags for what the record knows.
  const card = (question: string) => words([...html.matchAll(/<button type="button" class="xq-card"[\s\S]*?<\/button>/g)].map((m) => m[0]).find((one) => /aria-label="[^"]*"/.exec(one)![0].includes(`: ${question}`))!);
  assert.equal(card('Does training order matter?'), 'ACT on the arm P2 Does training order matter? Builds on 82 · How small can ACT be?; P3 · Is generalization inherited? Wait for the matched captures. follow-up');
  assert.equal(card('CNN policies'), 'ACT on the arm CNN policies: what do all our CNN results say? Write the CNN results up in one place. Then close the open loops.');
  assert.equal(card('Is generalization inherited?'), 'Sim matches real P3 Is generalization inherited? needs a rehearsal');
  assert.equal(card('Does the retrained ACT'), 'Sim matches real P5 Does the retrained ACT score as before? ready to queue');
  // Three directions have planned work: a pill each, and "All".
  assert.equal(words(html.slice(html.indexOf('<div class="xq-dirs"'), html.indexOf('<div class="xq-grid"'))), 'All 5 ACT on the arm 2 Sim matches real 2 A robot hand 1');
  assert.match(words(html), /\+ Plan an experiment/);
});

test('with nothing planned the Planned workspace says so in one line', () => {
  const none = experimentsView({ ...STORE, experiments: STORE.experiments.filter((e) => !types.unstarted(e)) }, NOW);
  const html = show(PlannedSheet, { view: none, onOpen: () => {}, onPlan: async () => {} });
  assert.match(words(html), /Nothing is planned in SO-ARM-101\. \+ Plan an experiment/);
  assert.doesNotMatch(html, /class="xq-dirs"|class="xq-card"(?! xq-plan)/);
});

test('a planned experiment\'s workspace offers "‹ Planned"; a started one\'s does not', () => {
  const props = { view: VIEW, onGoto: () => {}, onChange: async () => {}, onClose: () => {}, onChanged: () => {}, onPlanned: () => {}, fresh: false };
  for (const id of ['9002', '64', '9005']) assert.match(show(ExperimentWorkspace, { ...props, experiment: one(id) }), /class="srw-ico srw-up"><span aria-hidden="true">‹<\/span>Planned<\/button>/, id);
  for (const id of ['60', '63', '9001']) assert.doesNotMatch(show(ExperimentWorkspace, { ...props, experiment: one(id) }), /srw-up|Planned<\/button>/, id);
  // At the head of a planned one's brief there is no number, even under the key that was its number once.
  for (const id of ['9002', '64']) assert.doesNotMatch(show(ExperimentWorkspace, { ...props, experiment: one(id) }), /class="xp-top"><b>/, id);
});

test('a started experiment shows the number it was given, not its key', () => {
  const props = { view: VIEW, onGoto: () => {}, onChange: async () => {}, onClose: () => {}, onChanged: () => {}, onPlanned: () => {}, fresh: false };
  const html = show(ExperimentWorkspace, { ...props, experiment: one('9001') });
  assert.match(html, /class="xp-top"><b>82<\/b><span>Dec 5<\/span>/);
  assert.doesNotMatch(words(html), /9001/);
  assert.match(html, /aria-label="3D picture of experiment 82"/);
  // What it builds on is named by its number, and what built on it (a planned one) by its planned number.
  assert.match(words(html), /Builds on 63 · Led to P2/);
  assert.match(html, /title="Does training order matter\?"[^>]*>P2<\/button>/);
  assert.match(html, /name="buildsOn" value="63"/);
  // An older one goes by its key, which was its number.
  assert.match(show(ExperimentWorkspace, { ...props, experiment: one('60') }), /class="xp-top"><b>60<\/b>/);
});

test('snapshot pages of the Planned sheet, when asked for', { skip: !process.env.PLANNED_WS_SNAPSHOT }, () => {
  const out = process.env.PLANNED_WS_SNAPSHOT!;
  fs.mkdirSync(out, { recursive: true });
  for (const dark of [false, true]) for (const width of [1100, 400]) {
    fs.writeFileSync(path.join(out, `planned-sheet-${dark ? 'dark' : 'light'}-${width}.html`), `<!doctype html><html class="${dark ? 'dark' : ''}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Planned sheet</title>
<style>:root{--sans:system-ui,sans-serif;--mono:ui-monospace,monospace;--serif:Georgia,serif}body{margin:0;padding:20px;max-width:${width}px;background:${dark ? '#15120f' : '#fbf5ec'}}${EXPERIMENTS_CSS}.xh-pic{min-height:80px}</style>
<body>${show(PlannedSheet, { view: VIEW, onOpen: () => {}, onPlan: async () => {} })}</body></html>`);
  }
});
