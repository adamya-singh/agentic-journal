// The Experiments page serves several projects, one shown at a time: the switch at the top-left of the sky
// (ProjectSwitch.tsx), the GPU's line that every project shares (GpuQueue.tsx), his notes at the foot of the page
// (ProjectNotes.tsx), and an experiment's workspace asking the Journal about the experiment of its own project
// (ExperimentWork.tsx). Each is rendered as the page draws it, without Next.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as types from '../src/lib/experiments/types.ts';
import { HUES } from '../src/components/experiments/experiments-css.ts';
import { experimentsView } from '../src/lib/experiments/sunrise.ts';
import type { Experiment, ExperimentStore, ProjectSummary } from '../src/lib/experiments/types.ts';
import type { QueueNode } from '../src/lib/experiments/queue.ts';

// The components, transpiled as the other experiment UI tests do, without changing the repository's loader.
const require = createRequire(import.meta.url);
function load(file: string, stubs: Record<string, unknown>): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(fs.readFileSync(new URL(`../src/components/experiments/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('require', 'exports', code)((name: string) => (name in stubs ? stubs[name] : require(name)), exports);
  return exports;
}
const ProjectSwitch = load('ProjectSwitch.tsx', {}).ProjectSwitch as React.ComponentType<Record<string, unknown>>;
const QueuePlace = load('GpuQueue.tsx', { '@/lib/experiments/types': types, './experiments-css': { HUES }, './SceneCanvas': { SceneCanvas: () => null } }).QueuePlace as React.ComponentType<Record<string, unknown>>;
const NotesSection = load('ProjectNotes.tsx', {}).NotesSection as React.ComponentType<Record<string, unknown>>;
const show = (component: React.ComponentType<Record<string, unknown>>, props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(component, props));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const NOW = new Date('2026-12-07T12:00:00Z');
const PROJECTS: ProjectSummary[] = [
  { id: 'so-arm-101', name: 'SO-ARM-101', count: 81, running: 0, fresh: 0 },
  { id: 'qwen', name: 'Qwen Feature Playground', count: 17, running: 0, fresh: 3 },
];
const experiment = (id: string, question: string, direction: string): Experiment => ({
  id, when: '2026-12-01', day: 'Dec 1', order: Number(id), direction, status: 'running', question, answer: '', numbers: [], details: '',
  buildsOn: [], notes: '', flagged: false, groups: [], picture: 'stack', model: '',
});
const store = (id: string, project: string, direction: [string, string], experiments: Experiment[]): ExperimentStore => ({
  version: 1, id, project, directions: [{ id: direction[0], name: direction[1], hue: 2, order: 0 }], experiments,
});
const soArm = experimentsView(store('so-arm-101', 'SO-ARM-101', ['act', 'ACT on the arm'], [experiment('77', 'Do corrected joints help ACT?', 'act')]), NOW);
const qwen = experimentsView(store('qwen', 'Qwen Feature Playground', ['own', 'An SAE of my own'], [experiment('12', 'Does a wider SAE find more of my features?', 'own')]), NOW);
const place = (project: string, id: string): QueueNode => ({
  key: `analysis-${id}`, project, experiment: id, name: 'a queue script', analysis: 900, running: false, stages: [], stage: 0,
  jobs: { total: 7, done: 0, failed: 0 }, current: null, startedAt: null, leftSeconds: 3600, startsAt: null,
});
const inLine = (node: QueueNode) => show(QueuePlace, { node, place: 1, next: true, view: soArm, others: { projects: PROJECTS, views: { qwen } }, now: NOW.getTime(), onOpen: () => {} });

test('the switch shows each project with its count, the showing one pressed, and "3 new results" on the one not showing', () => {
  const html = show(ProjectSwitch, { projects: PROJECTS, showing: 'so-arm-101', onShow: () => {}, onAdd: () => {} });
  assert.equal(words(html), 'SO-ARM-101 81 Qwen Feature Playground 17 3 new results +');
  assert.match(html, /<button type="button" aria-pressed="true" title="Showing SO-ARM-101" aria-label="SO-ARM-101, 81 experiments, showing">/);
  assert.match(html, /<button type="button" aria-pressed="false" title="Show Qwen Feature Playground: 3 new results" aria-label="Qwen Feature Playground, 17 experiments, 3 new results">/);
  assert.equal((html.match(/class="xs-wait"/g) ?? []).length, 1);
});

test('a place in the GPU\'s line of the other project carries that project\'s name; one of the showing project does not', () => {
  const theirs = inLine(place('qwen', '12')), ours = inLine(place('so-arm-101', '77'));
  assert.match(theirs, /class="gq-node other"/);
  assert.match(words(theirs), /^1 12 Next Qwen Feature Playground An SAE of my own Does a wider SAE find more of my features\?/);
  assert.match(theirs, /aria-label="Place 1 in line, waiting: Qwen Feature Playground, experiment 12, Does a wider SAE find more of my features\?\. Shows Qwen Feature Playground and opens its workspace\."/);
  assert.match(ours, /class="gq-node"/);
  assert.doesNotMatch(ours, /gq-proj|Qwen/);
  assert.match(words(ours), /^1 77 Next ACT on the arm Do corrected joints help ACT\?/);
});

test('the Notes section shows his note with its date', () => {
  const note = { id: 'n1', at: '2026-12-06T15:00:00Z', text: 'I want to know what Qwen sees in my own chats.\n\nNot the published features: mine.' };
  const html = show(NotesSection, { notes: [note], error: '', onSave: async () => true });
  assert.equal(words(html), 'Notes. Why this project, in your own words. I want to know what Qwen sees in my own chats. Not the published features: mine. Dec 6, 2026 · you + Note');
  assert.doesNotMatch(html, /Nothing written yet/);
});

test('the Notes section says "Nothing written yet." when there is no note', () => {
  assert.equal(words(show(NotesSection, { notes: [], error: '', onSave: async () => true })), 'Notes. Why this project, in your own words. Nothing written yet. + Note');
});

test('an experiment\'s write-up request names its project', () => {
  // React's hooks as one call of the hook sees them: its effect runs at once, as on the page once it has drawn.
  const hooks = { ...React, useState: <T,>(start: T) => [start, () => {}], useEffect: (effect: () => void) => { effect(); } };
  const work = load('ExperimentWork.tsx', {
    react: hooks, '@/components/markdown/Markdown': { Markdown: () => null }, '@/lib/experiments/types': types,
    './ExperimentPost': {}, './LaunchPanel': {}, './RunCharts': {}, './ReviewMark': {},
  });
  const asked: string[] = [];
  const was = { fetch: globalThis.fetch, document: (globalThis as { document?: unknown }).document };
  globalThis.fetch = (async (url: string) => { asked.push(url); return new Response(JSON.stringify({ success: true, data: null })); }) as typeof fetch;
  (globalThis as { document?: unknown }).document = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} };
  try {
    (work.useWriteup as (project: string, id: string) => unknown)('qwen', '00');
    (work.useWriteup as (project: string, id: string) => unknown)('so-arm-101', '62');
  } finally {
    globalThis.fetch = was.fetch;
    (globalThis as { document?: unknown }).document = was.document;
  }
  assert.deepEqual(asked, ['/api/experiments/writeup?project=qwen&id=00', '/api/experiments/writeup?project=so-arm-101&id=62']);
});
