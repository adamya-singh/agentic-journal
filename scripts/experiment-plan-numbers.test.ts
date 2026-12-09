// Planned experiments have numbers of their own, P1, P2, …, for referring to them among the planned ones: "P13" is
// the experiment whose key is 9013 (lib/experiments/types.ts's planNumber). They have nothing to do with the timeline's
// numbers: a planned one still has none, and when it starts it is given its number and its P number is gone. Each test
// is one result he, a chat with OpenClaw or a tool receives: the page as it is drawn, the routes' answers, and what a
// chat's first turn is told.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { NextRequest } from 'next/server';
import * as types from '../src/lib/experiments/types.ts';
import { HUES, STATUS_COLOURS } from '../src/components/experiments/experiments-css.ts';
import { experimentsView } from '../src/lib/experiments/sunrise.ts';
import type { Experiment, ExperimentAnswer, ExperimentsView, ExperimentStore, Writeup } from '../src/lib/experiments/types.ts';
import type { LaunchPlan, MonitorView } from '../src/lib/experiments/launches.ts';
import type { TaskBrief } from '../src/lib/task-brief.ts';

let records: typeof import('../src/app/api/experiments/route');
let writeups: typeof import('../src/app/api/experiments/writeup/route');
let launches: typeof import('../src/app/api/experiments/launch/route');
let briefs: typeof import('../src/app/api/tasks/brief/route');
let taskChat: typeof import('../src/lib/task-chat');

const saved = { ...process.env };
let dir: string, data: string;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'experiment-plan-numbers-test-'));
  Object.assign(process.env, { GPU_QUEUE_DISABLED: '1', GPU_HISTORY_DISABLED: '1' });
  delete process.env.LAUNCH_ROOT;
  records = await import('../src/app/api/experiments/route');
  writeups = await import('../src/app/api/experiments/writeup/route');
  launches = await import('../src/app/api/experiments/launch/route');
  briefs = await import('../src/app/api/tasks/brief/route');
  taskChat = await import('../src/lib/task-chat');
});
after(() => { process.env = saved; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  data = fs.mkdtempSync(path.join(dir, 'data-'));
  process.env.BACKEND_DATA_DIR = data;
});

const BASE = 'http://localhost/api/experiments';
type Named = { id: string; number: string | null; plan: string | null };
type Answer = { status: number; body: { success: boolean; error?: string; data: unknown; experiment?: ExperimentAnswer | Named | null } };
const json = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.json() });
const send = (method: string, url: string, body: unknown) => new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const page = async (project?: string) => (await json(await records.GET(new Request(project === undefined ? BASE : `${BASE}?project=${project}`)))).body.data as ExperimentsView;
const change = async (body: unknown) => json(await records.POST(send('POST', BASE, body)));
const brief = async (taskId: string) => (await json(await briefs.GET(new NextRequest(`http://localhost/api/tasks/brief?id=${taskId}`)))).body.data as TaskBrief;
const plan = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'experiment-launch', 'plan75.json'), 'utf8')) as LaunchPlan;
const planned = async (question: string, extra: Record<string, unknown> = {}) =>
  (await change({ op: 'create', experiment: { question, status: 'planned', direction: 'main', when: '2026-12-07', ...extra } })).body.experiment as ExperimentAnswer;
const asked = (answer: Answer) => answer.body.experiment as Named;

// ---- The routes, the sky and the briefs.

test('planned experiments are P1, P2, … in every project, on the sky and in what the routes answer', async () => {
  const first = await planned('Does a slower release fix the limiter frames?');
  const second = await planned('Is the wrist camera enough?', { status: 'ready' });
  assert.deepEqual([first.id, first.number, first.plan], ['9001', null, 'P1']);
  assert.deepEqual([second.id, second.number, second.plan], ['9002', null, 'P2']);
  const soArm = await page();
  // A ready one is on the sky: it leads with its P number, as a started one leads with its number.
  assert.equal(soArm.sunrise.forms['exp-9002']!.name, 'P2 · Is the wrist camera enough?');
  assert.equal(soArm.sunrise.forms['exp-9001']!.name, 'P1 · Does a slower release fix the limiter frames?');
  assert.match(soArm.sunrise.forms['exp-53']!.name, /^53 · /);
  // Qwen's three planned ones (its seed) are P1 to P3, and the next one planned there is P4: each project starts at P1.
  const qwen = await page('qwen');
  assert.deepEqual(qwen.planned.map((p) => qwen.sunrise.forms[`exp-qwen-${p.id}`]!.name.split(' · ')[0]), ['P1', 'P2', 'P3']);
  const fourth = (await change({ op: 'create', project: 'qwen', experiment: { question: 'Does the SAE find refusal features?', status: 'planned', direction: 'own' } })).body.experiment as ExperimentAnswer;
  assert.deepEqual([fourth.id, fourth.plan], ['9004', 'P4']);
  // A started one has no P number in any answer.
  const run = (await change({ op: 'create', experiment: { question: 'Run now?', direction: 'main' } })).body.experiment as ExperimentAnswer;
  assert.deepEqual([run.number, run.plan], ['54', null]);
});

test('a P number stays put when another planned one starts or is deleted, is never given again, and goes when it starts', async () => {
  for (const q of ['First?', 'Second?', 'Third?']) await planned(q);
  // P1 starts: it is given the next number, 54, and has no P number any more; P2 and P3 keep theirs.
  const started = await change({ op: 'update', id: 'P1', patch: { status: 'running' } });
  assert.deepEqual([asked(started).id, asked(started).number, asked(started).plan], ['9001', '54', null]);
  let shown = await page();
  assert.equal(shown.sunrise.forms['exp-9001']!.name, '54 · First?');
  assert.deepEqual(['9002', '9003'].map((k) => shown.sunrise.forms[`exp-${k}`]!.name), ['P2 · Second?', 'P3 · Third?']);
  // P3, the newest, is deleted: the next one planned is P4, not P3 again; P2 is still P2.
  assert.equal((await change({ op: 'remove', id: 'P3' })).status, 200);
  assert.equal((await planned('Fourth?')).plan, 'P4');
  assert.equal((await change({ op: 'remove', id: 'p4' })).status, 200);
  assert.equal((await planned('Fifth?')).plan, 'P5');
  shown = await page();
  assert.equal(shown.sunrise.forms['exp-9002']!.name, 'P2 · Second?');
  // Put back to planned, the started one shows its P number again (it has no timeline number while it waits).
  const back = await change({ op: 'update', id: '54', patch: { status: 'planned' } });
  assert.deepEqual([back.body.experiment!.number, (back.body.experiment as ExperimentAnswer).plan], [null, 'P1']);
  // The timeline's numbers are untouched: the next experiment to start after 54 is 55.
  assert.equal((await change({ op: 'update', id: 'P2', patch: { status: 'running' } })).body.experiment!.number, '55');
});

test('a chat or tool that says "P13" or "p13" reaches that planned experiment through every route, and its files stay under the key', async () => {
  for (let n = 1; n <= 13; n++) await planned(`Planned ${n}?`);
  // A change, by P number and in lower case.
  const noted = await change({ op: 'update', id: 'p13', patch: { notes: 'Said as p13.' } });
  assert.equal(noted.status, 200);
  assert.deepEqual([noted.body.experiment!.id, (noted.body.experiment as ExperimentAnswer).plan], ['9013', 'P13']);
  // A write-up saved as P13 is read back as P13, p13 and 9013, and kept under the key.
  const put = await json(await writeups.PUT(send('PUT', `${BASE}/writeup`, { id: 'P13', writeup: { question: 'Planned 13?', outcome: 'Not run yet.' } })));
  assert.deepEqual(put.body.experiment, { id: '9013', number: null, plan: 'P13' });
  for (const id of ['P13', 'p13', '9013']) {
    const read = await json(await writeups.GET(new Request(`${BASE}/writeup?id=${id}`)));
    assert.equal((read.body.data as Writeup).outcome, 'Not run yet.', id);
    assert.deepEqual(read.body.experiment, { id: '9013', number: null, plan: 'P13' });
  }
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(data, 'experiments', 'writeups.json'), 'utf8')).writeups), ['9013']);
  // A launch plan saved as P2 is the key's.
  const saved = await json(await launches.PUT(send('PUT', `${BASE}/launch`, { id: 'P2', plan })));
  assert.equal(saved.status, 200);
  assert.equal(((await json(await launches.GET(new Request(`${BASE}/launch?id=9002`)))).body.data as MonitorView).launch.plan.script, plan.script);
  // What a new one builds on may be named by P number; it is kept as the key.
  const next = (await change({ op: 'create', experiment: { question: 'After P13?', status: 'planned', direction: 'main', buildsOn: ['P13', '53'] } })).body.experiment as ExperimentAnswer;
  assert.deepEqual(next.buildsOn, ['9013', '53']);
  // A P number nobody has is no experiment.
  for (const id of ['P0', 'P99', 'P']) assert.equal((await change({ op: 'update', id, patch: { notes: 'x' } })).status, 404, id);
  // Once it has started, "P13" still reaches it (a chat may still say it), though nothing shows it any more.
  await change({ op: 'update', id: 'P13', patch: { status: 'running' } });
  const later = await change({ op: 'update', id: 'P13', patch: { notes: 'Still reached.' } });
  assert.deepEqual([later.body.experiment!.id, later.body.experiment!.number, (later.body.experiment as ExperimentAnswer).plan], ['9013', '54', null]);
});

test('a chat in a planned experiment\'s workspace is told it is P13 and which key that is for API calls', async () => {
  for (let n = 1; n <= 13; n++) await planned(`Planned ${n}?`);
  const told = await brief('exp-9013');
  assert.equal(told.facts.find((f) => f.k === 'Experiment')?.v, 'P13, planned, no number yet (it is given one when it starts), Dec 7');
  const key = told.facts.find((f) => f.k === 'Key')?.v ?? '';
  assert.match(key, /^9013, not a number: /);
  assert.match(key, /He calls it P13, its planned number \(only among the planned experiments: not a timeline number, and gone once it starts\); in API calls send its key, 9013 \(the routes take "P13" too\)\.$/);
  const firstTurn = taskChat.briefContext(told);
  assert.match(firstTurn, /- Experiment: P13, planned, no number yet/);
  assert.match(firstTurn, /- Key: 9013, .*He calls it P13/);
  // Once it starts the brief says its number, and nothing of P13.
  await change({ op: 'update', id: 'P13', patch: { status: 'running' } });
  const startedBrief = await brief('exp-9013');
  assert.equal(startedBrief.facts.find((f) => f.k === 'Experiment')?.v, '54, Dec 7');
  assert.doesNotMatch(JSON.stringify(startedBrief.facts), /P13/);
});

test('a chat in the Planned workspace is told each planned experiment as "P13", with its key, and what a P number is', async () => {
  await planned('Does a slower release fix the limiter frames?', { details: 'Slow the release ramp to 40 ms and record 20 episodes.' });
  await planned('Is the wrist camera enough?', { buildsOn: ['P1', '53'] });
  await planned('Can it stack two cubes?');
  // Its rehearsed launch plan, saved as P3, makes it ready to queue: on the sky, out of the box.
  assert.equal((await json(await launches.PUT(send('PUT', `${BASE}/launch`, { id: 'P3', plan })))).status, 200);
  const told = await brief('exp-planned');
  const box = told.facts.slice(told.facts.findIndex((f) => f.k === 'In the box'), told.facts.findIndex((f) => f.k === 'Ready to queue (on the sky)'));
  assert.deepEqual(box.map((f) => f.v), [
    'P1: Does a slower release fix the limiter frames? (Main policy; key 9001; no launch plan)',
    'P2: Is the wrist camera enough? (Main policy; key 9002; builds on P1, 53; no launch plan)',
  ]);
  assert.equal(told.facts.find((f) => f.k === 'Ready to queue (on the sky)')?.v, 'P3: Can it stack two cubes? (Main policy; key 9003; launch plan, rehearsal passed)');
  assert.equal(told.facts.find((f) => f.k === 'Planned numbers')?.v,
    'He names a planned experiment by its planned number, P1, P2, …: P13 is key 9013 (the key less 9000). It is only for the planned ones, not a timeline number, and goes when one starts. In API calls send the key (the routes take "P13" too).');
  assert.match(told.notesMarkdown ?? '', /\n- P1: Slow the release ramp to 40 ms/);
  const firstTurn = taskChat.briefContext(told);
  for (const line of ['- In the box: P1: ', '- : P2: ', '- Planned numbers: He names a planned experiment by its planned number']) assert.ok(firstTurn.includes(line), line);
  assert.ok((told.notesMarkdown ?? '').length <= 1500);
  // Qwen's are P1 to P3 too.
  const qwen = await brief('exp-qwen-planned');
  assert.deepEqual(qwen.facts.filter((f) => /; key 900\d/.test(f.v)).map((f) => f.v.slice(0, 4)), ['P1: ', 'P2: ', 'P3: ']);
});

// ---- The page, as it is drawn (without Next).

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
const TaskPane = (props: { back?: { label: string }; briefHead?: React.ReactNode; sheets?: { id: string; node: React.ReactNode }[] }) => React.createElement('div', { className: 'srp' },
  props.back ? React.createElement('button', { type: 'button', className: 'srw-ico srw-up' }, props.back.label) : null,
  props.briefHead, ...(props.sheets ?? []).map((sheet) => React.createElement('section', { key: sheet.id }, sheet.node)));
const PlannedBox = load('PlannedBox.tsx', { '@/lib/experiments/types': types }).PlannedBox as React.ComponentType<Record<string, unknown>>;
const PlannedSheet = load('PlannedWorkspace.tsx', { '@/components/sunrise/TaskPane': { TaskPane }, '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas }, './naming': naming }).PlannedSheet as React.ComponentType<Record<string, unknown>>;
const pane = load('ExperimentPane.tsx', { '@/lib/experiments/types': types, './experiments-css': css, './SceneCanvas': { SceneCanvas }, './scenes': { PICTURES: { stack: 'A stack' } }, './naming': naming });
const ExperimentWorkspace = load('ExperimentWorkspace.tsx', {
  '@/components/sunrise/TaskPane': { TaskPane }, '@/lib/experiments/types': types, './ExperimentPane': pane,
  './ExperimentWork': { WriteupTab: () => null, useWriteup: () => undefined },
}).ExperimentWorkspace as React.ComponentType<Record<string, unknown>>;
const show = (component: React.ComponentType<Record<string, unknown>>, props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(component, props));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// A record with fourteen planned (P1 to P14, P11 ready to queue, P12 deleted long ago so there is none), one planned
// before plan keys (key 64, no P number) and two started, one of them under a plan key (9015, given the number 82).
const NOW = new Date('2026-12-07T12:00:00Z');
const experiment = (id: string, patch: Partial<Experiment>): Experiment => ({
  id, when: '2026-12-01', day: 'Dec 1', order: Number(id), direction: 'act', status: 'planned', question: `Question ${id}?`, answer: '', numbers: [],
  details: '', buildsOn: [], notes: '', flagged: false, groups: [], picture: 'stack', model: '', ...patch,
});
const STORE: ExperimentStore = {
  version: 1, id: 'so-arm-101', project: 'SO-ARM-101', lastPlanKey: '9015',
  directions: [{ id: 'act', name: 'ACT on the arm', hue: 2, order: 0 }, { id: 'hand', name: 'A robot hand', hue: 7, order: 1 }],
  experiments: [
    experiment('60', { status: 'worked', question: 'Are the joint zeros off?' }),
    experiment('64', { question: 'CNN policies: what do all our CNN results say?' }),
    ...Array.from({ length: 14 }, (_, i) => String(9001 + i)).filter((k) => k !== '9012').map((k) => experiment(k, {
      question: k === '9013' ? 'Can a hand pick up a cube?' : k === '9003' ? 'Does training order matter?' : `Question ${k}?`,
      direction: k === '9013' ? 'hand' : 'act', status: k === '9011' ? 'ready' as const : 'planned' as const,
      buildsOn: k === '9003' ? ['9013', '60'] : [], notes: k === '9014' ? 'Ask about the cube grip first.' : '',
    })),
    experiment('9015', { number: '82', status: 'worked', question: 'How small can ACT be?', buildsOn: ['9013'] }),
  ],
};
const VIEW: ExperimentsView = experimentsView(STORE, NOW, { 9011: 'ok' });
const one = (id: string) => STORE.experiments.find((e) => e.id === id)!;
/** The cards the sheet shows, as [planned number, question], with Find holding `typed`. */
function cards(typed: string): string[][] {
  const kept: Record<string, string> = { 'experiments-planned-place': JSON.stringify({ 'so-arm-101': { filter: null, find: typed, scroll: 0 } }) };
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => kept[k] ?? null, setItem: () => {} };
  try {
    const html = show(PlannedSheet, { view: VIEW, onOpen: () => {}, onPlan: async () => {} });
    return [...html.matchAll(/<button type="button" class="xq-card"[\s\S]*?<\/button>/g)].map((m) => [/class="xq-pn">([^<]+)</.exec(m[0])?.[1] ?? '', /class="xq-q">([^<]+)</.exec(m[0])![1]!]);
  } finally { delete (globalThis as { sessionStorage?: unknown }).sessionStorage; }
}

test('the Planned box and the Planned workspace\'s cards show each planned experiment\'s P number, quiet, never as a timeline number', () => {
  const box = show(PlannedBox, { view: VIEW, onOpen: () => {}, onOpenAll: () => {} });
  // The one planned before plan keys has none; the others lead with theirs.
  assert.equal(words(box), 'Planned · 13 CNN policies: what do all our CNN results say? P1 Question 9001? P2 Question 9002? +10 more');
  assert.match(box, /<span class="xb-pn">P1<\/span><span class="xb-q">Question 9001\?<\/span>/);
  assert.match(box, /aria-label="Planned experiment P1: Question 9001\?"/);
  assert.doesNotMatch(box, /<b>|9001<|>P1 · /);
  // The sheet: every unstarted one a card, the ready one first, each with its P number in its own quiet label.
  const all = cards('');
  assert.deepEqual(all.slice(0, 3), [['P11', 'Question 9011?'], ['', 'CNN policies: what do all our CNN results say?'], ['P1', 'Question 9001?']]);
  assert.deepEqual(all.map(([p]) => p).filter(Boolean).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11', 'P13', 'P14']);
  const html = show(PlannedSheet, { view: VIEW, onOpen: () => {}, onPlan: async () => {} });
  const card = words([...html.matchAll(/<button type="button" class="xq-card"[\s\S]*?<\/button>/g)].map((m) => m[0]).find((c) => c.includes('Does training order matter?'))!);
  // What it builds on: a planned one by its P number, a started one by its number.
  assert.equal(card, 'ACT on the arm P3 Does training order matter? Builds on P13 · Can a hand pick up a cube?; 60 · Are the joint zeros off?');
  assert.match(html, /aria-label="Planned experiment P13, A robot hand: Can a hand pick up a cube\?"/);
  assert.match(html, /<input type="search" class="xq-find" placeholder="Find P13, or words" aria-label="Find a planned experiment by its P number or its words" value=""\/>/);
});

test('Find in the Planned workspace finds "P13", "p13" or "13" alone, and words in a question or note', () => {
  for (const typed of ['P13', 'p13', '13', ' p 13 ']) assert.deepEqual(cards(typed), [['P13', 'Can a hand pick up a cube?']], typed);
  assert.deepEqual(cards('P1'), [['P1', 'Question 9001?']]);
  assert.deepEqual(cards('cube'), [['P13', 'Can a hand pick up a cube?'], ['P14', 'Question 9014?']]);   // P14's note names the cube
  // P12 was deleted, and a timeline number is not a P number: nothing.
  assert.deepEqual(cards('P12'), []);
  assert.deepEqual(cards('82'), []);
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: () => JSON.stringify({ 'so-arm-101': { filter: null, find: 'P12', scroll: 0 } }), setItem: () => {} };
  try { assert.match(words(show(PlannedSheet, { view: VIEW, onOpen: () => {}, onPlan: async () => {} })), /No planned experiment here is “P12”\./); }
  finally { delete (globalThis as { sessionStorage?: unknown }).sessionStorage; }
});

test('a planned experiment\'s own workspace shows its P number at its head and in its title; a started one its number', () => {
  const props = { view: VIEW, onGoto: () => {}, onChange: async () => {}, onClose: () => {}, onChanged: () => {}, onPlanned: () => {}, fresh: false };
  const html = show(ExperimentWorkspace, { ...props, experiment: one('9013') });
  assert.match(html, /class="xp-top"><span class="xp-pn" title="[^"]+">P13<\/span><span>Dec 1<\/span>/);
  assert.match(html, /aria-label="3D picture of the planned experiment P13 &quot;Can a hand pick up a cube\?&quot;"/);
  // What led from it, and the edit form, name it by its P number; the form's P numbers are taken back as keys.
  assert.match(words(html), /Led to P3 82/);
  assert.match(html, /name="buildsOn" value=""/);
  assert.match(show(ExperimentWorkspace, { ...props, experiment: one('9003') }), /name="buildsOn" value="P13, 60"/);
  // The workspace's title is the sky form's name, which leads with it.
  assert.equal(VIEW.sunrise.forms['exp-9013']!.name, 'P13 · Can a hand pick up a cube?');
  assert.equal(VIEW.sunrise.forms['exp-9011']!.name, 'P11 · Question 9011?');
  // Started: its number, no P number.
  const started = show(ExperimentWorkspace, { ...props, experiment: one('9015') });
  assert.match(started, /class="xp-top"><b>82<\/b><span>Dec 1<\/span>/);
  assert.doesNotMatch(started, /xp-pn|P15/);
  assert.equal(VIEW.sunrise.forms['exp-9015']!.name, '82 · How small can ACT be?');
  // Planned before plan keys: neither.
  assert.doesNotMatch(show(ExperimentWorkspace, { ...props, experiment: one('64') }), /xp-pn|class="xp-top"><b>/);
});
