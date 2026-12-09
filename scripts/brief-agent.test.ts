import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../src/lib/types';
import { buildTaskBrief, type BriefTaskRef } from '../src/lib/task-brief';
import {
  buildBriefAgentPrompt,
  mergeAgentLayer,
  needsFill,
  queueFills,
  taskFingerprint,
  validateAgentReply,
  BRIEF_PROMPT_VERSION,
  type AgentRecord,
  type QueuedAgentRecord,
} from '../src/lib/brief-agent';
import { nextWorkRecord, resolveWork, workHash } from '../src/lib/hook-work';
import type { WorkBlock } from '../src/lib/shapes/work';
import { isCanvasItemLink, isGenericLink } from '../src/lib/deep-link';

const now = new Date(2026, 9, 8, 12, 0);   // Thu Oct 8 2026
const t = (id: string, text: string, extra: Partial<Task> = {}): BriefTaskRef => ({ task: { id, text, ...extra }, listType: 'have-to-do' });
const tasks: BriefTaskRef[] = [
  t('ff', '[Data Context] Fair Face', { dueDate: '2026-10-09' }),
  t('pres', '[Data Context] In Person Presentation', { dueDate: '2026-10-12' }),
  t('dup', '[Data Context] Fair Face reflection', { dueDate: '2026-10-09' }),
  { task: { id: 'movie', text: 'Watch The Others' }, listType: 'want-to-do' },
];
const ctx = { taskId: 'ff', openTaskIds: new Set(tasks.map((r) => r.task.id)), today: '2026-10-08' };

const reply = {
  summary: 'Read the Fair Face assignment on Canvas.',
  stakes: '20-point reflection on facial recognition bias.',
  next: { label: 'Open the assignment', detail: 'Instructions and rubric are there.', href: 'https://rutgers.instructure.com/courses/1/assignments/2', src: 'canvas' },
  steps: [
    { text: 'Read the two linked articles', src: 'canvas' },
    { text: 'Write 500 words', src: 'canvas' },
    { text: '', src: 'canvas' },                                   // dropped: empty
  ],
  facts: [
    { k: 'Points', v: '20', src: 'canvas' },
    { k: 'Due', v: 'Fri Oct 9, 11:59 PM', src: 'canvas' },          // dropped at merge: the rules already have Due
  ],
  links: [
    { label: 'Assignment', href: 'https://rutgers.instructure.com/courses/1/assignments/2', kind: 'canvas', src: 'canvas' },
    { label: 'Bad', href: 'javascript:alert(1)', kind: 'link', src: 'web' },   // dropped: not http(s)
  ],
  flags: [
    { level: 'warn', text: 'Nothing is planned and it is due tomorrow.', src: 'agent', action: { kind: 'plan', label: 'Block 8–10pm tonight', date: '2026-10-08', start: '8pm', end: '10pm' } },
    { level: 'info', text: 'Looks like the same assignment as the reflection task.', src: 'agent', action: { kind: 'merge', label: 'Merge', taskIds: ['dup'] } },
    { level: 'warn', text: 'Old plan.', src: 'agent', action: { kind: 'plan', label: 'Yesterday', date: '2026-10-07', start: '8pm' } },     // action dropped: past
    { level: 'warn', text: 'Backwards.', src: 'agent', action: { kind: 'plan', label: 'Back', date: '2026-10-09', start: '10pm', end: '8pm' } }, // action dropped
    { level: 'info', text: 'Merge with self.', src: 'agent', action: { kind: 'merge', label: 'Self', taskIds: ['ff'] } },                   // action dropped
    { level: 'weird', text: 'Unknown level becomes info.', src: 'somewhere' },
  ],
  related: [
    { taskId: 'pres', rel: 'same unit', src: 'agent' },
    { taskId: 'nope', rel: 'ghost', src: 'agent' },                   // dropped: not an open task
  ],
  sections: [{ title: 'Rubric', markdown: '- Thesis (5)\n- Evidence (10)', src: 'canvas' }],
};

test('validation keeps good items and drops the ones that cannot be trusted', () => {
  const result = validateAgentReply(reply, ctx);
  assert.ok(result.ok);
  if (!result.ok) return;
  const l = result.layer;
  assert.equal(l.steps.length, 2);
  assert.deepEqual(l.links.map((x) => x.label), ['Assignment']);
  assert.deepEqual(l.related.map((r) => r.taskId), ['pres']);
  assert.deepEqual(l.flags.map((f) => f.action?.kind ?? null), ['plan', 'merge', null, null, null, null]);
  assert.equal(l.flags[5].level, 'info');
  assert.equal(l.flags[5].src, 'agent');
  assert.equal(l.next?.href, 'https://rutgers.instructure.com/courses/1/assignments/2');
  assert.notEqual(l.flags[0].action?.id, l.flags[1].action?.id);
});

test('a reply without a summary or not an object is an error', () => {
  assert.equal(validateAgentReply({ steps: [] }, ctx).ok, false);
  assert.equal(validateAgentReply([], ctx).ok, false);
  assert.equal(validateAgentReply(null, ctx).ok, false);
});

test('merging fills gaps, keeps the rules first, and marks OpenClaw lines', () => {
  const brief = buildTaskBrief({ taskId: 'ff', tasks, completed: [], journal: [], now });
  assert.ok(brief);
  if (!brief) return;
  assert.ok(brief.flags.some((f) => /^Only the title/.test(f.text)));
  const checked = validateAgentReply(reply, ctx);
  assert.ok(checked.ok);
  if (!checked.ok) return;
  const record: AgentRecord = {
    taskId: 'ff', fingerprint: 'x', status: 'done', queuedAt: now.toISOString(), startedAt: null,
    finishedAt: now.toISOString(), error: null, failures: 0, layer: checked.layer, doneActions: ['a1'],
  };
  const merged = mergeAgentLayer(brief, record, { tasks: new Map(tasks.map((r) => [r.task.id, r])), now });

  assert.equal(merged.agent?.status, 'done');
  assert.equal(merged.agent?.summary, 'Read the Fair Face assignment on Canvas.');
  assert.equal(merged.stakes, brief.stakes ?? '20-point reflection on facial recognition bias.');
  assert.equal(merged.next?.label, brief.next?.href || brief.next?.taskId ? brief.next.label : 'Open the assignment');
  assert.equal(merged.facts.filter((f) => f.k === 'Due').length, 1, 'rule Due kept, agent Due dropped');
  assert.ok(merged.facts.some((f) => f.k === 'Points' && f.oc));
  assert.ok(!merged.flags.some((f) => /^Only the title/.test(f.text)), 'gap flag goes once OpenClaw adds content');
  const plan = merged.flags.find((f) => f.action?.kind === 'plan');
  assert.equal(plan?.action?.done, true);
  const merge = merged.flags.find((f) => f.action?.kind === 'merge')?.action;
  assert.ok(merge && merge.kind === 'merge');
  if (merge?.kind === 'merge') {
    assert.deepEqual(merge.titles, ['[Data Context] Fair Face reflection']);
    assert.deepEqual(merge.listTypes, ['have-to-do']);
  }
  const rel = merged.related.find((r) => r.taskId === 'pres');
  assert.ok(rel);
  assert.equal(merged.sections.at(-1)?.title, 'Rubric');
  assert.equal(merged.sections.at(-1)?.oc, true);
});

test('a record without a layer only adds the status', () => {
  const brief = buildTaskBrief({ taskId: 'ff', tasks, completed: [], journal: [], now })!;
  const merged = mergeAgentLayer(brief, {
    taskId: 'ff', fingerprint: 'x', status: 'running', queuedAt: now.toISOString(), startedAt: now.toISOString(),
    finishedAt: null, error: null, failures: 0, layer: null, doneActions: [],
  }, { tasks: new Map(), now });
  assert.equal(merged.agent?.status, 'running');
  assert.deepEqual(merged.facts, brief.facts);
  assert.equal(mergeAgentLayer(brief, undefined, { tasks: new Map(), now }), brief);
});

test('a task is filled when new, changed, stale, stuck or due a retry', () => {
  const fp = taskFingerprint(tasks[0].task);
  assert.notEqual(fp, taskFingerprint({ ...tasks[0].task, notesMarkdown: 'new notes' }));
  const base: AgentRecord = {
    taskId: 'ff', fingerprint: fp, status: 'done', queuedAt: now.toISOString(), startedAt: null,
    finishedAt: now.toISOString(), error: null, failures: 0, layer: null, doneActions: [], promptVersion: BRIEF_PROMPT_VERSION,
  };
  const later = (ms: number) => new Date(now.getTime() + ms);
  // A brief written by an older prompt (before hooks) is filled again, once: a failed refill follows the retry rules.
  assert.equal(needsFill({ ...base, promptVersion: undefined }, fp, later(60_000)), true);
  assert.equal(needsFill({ ...base, promptVersion: 1 }, fp, later(60_000)), true);
  assert.equal(needsFill({ ...base, promptVersion: 1, status: 'failed', failures: 3 }, fp, later(2 * 3600_000)), false);
  assert.equal(needsFill({ ...base, promptVersion: 1, status: 'failed', failures: 3 }, fp, later(25 * 3600_000)), true);
  assert.equal(needsFill(undefined, fp, now), true);
  assert.equal(needsFill(base, fp, later(60_000)), false);
  assert.equal(needsFill(base, 'other', later(60_000)), true);
  assert.equal(needsFill(base, fp, later(4 * 864e5)), true);
  assert.equal(needsFill({ ...base, status: 'queued' }, fp, later(4 * 864e5)), false);
  assert.equal(needsFill({ ...base, status: 'running', startedAt: now.toISOString() }, fp, later(5 * 60_000)), false);
  assert.equal(needsFill({ ...base, status: 'running', startedAt: now.toISOString() }, fp, later(20 * 60_000)), true);
  assert.equal(needsFill({ ...base, status: 'failed', failures: 1 }, fp, later(30 * 60_000)), false);
  assert.equal(needsFill({ ...base, status: 'failed', failures: 1 }, fp, later(2 * 3600_000)), true);
  assert.equal(needsFill({ ...base, status: 'failed', failures: 3 }, fp, later(2 * 3600_000)), false);
});

test('the prompt carries the task, the rules brief and the ids it may use', () => {
  const brief = buildTaskBrief({ taskId: 'ff', tasks, completed: [], journal: [], now })!;
  const prompt = buildBriefAgentPrompt({
    brief, task: tasks[0].task, otherTasks: [{ id: 'pres', text: tasks[1].task.text, due: '2026-10-12' }], now,
  });
  assert.match(prompt, /READ ONLY/);
  assert.match(prompt, /Task: \[Data Context\] Fair Face/);
  assert.match(prompt, /pres \| \[Data Context\] In Person Presentation \| due 2026-10-12/);
  assert.match(prompt, /"kind":"merge"/);
});

const hook = {
  shape: 'list', icon: 'school', kind: 'reflection', name: 'Write the Fair Face reflection', next: 'Finish the opening paragraph',
  what: 'A 500-word reflection on facial recognition bias for Data Context, due Friday on Canvas.',
  did: ['Read the assignment on Canvas', 'Read both linked articles', 'Outlined the reflection'],
  say: ['Start the Fair Face reflection.', 'It is outlined and the opening sentence is written.'],
  parts: [{ kind: 'rows', check: true, items: [{ text: 'Read the two articles', done: true }, { text: 'Finish the opening paragraph' }, { text: 'Write the evidence section' }] }],
  work: { title: 'Fair Face reflection', blocks: [{ kind: 'doc', id: 'draft', body: '# Fair Face\n\nFacial recognition fails unevenly, and' }] },
};

test('a hook rides in the layer and onto the brief; a bad hook is dropped and the brief still lands', () => {
  const good = validateAgentReply({ ...reply, hook }, { ...ctx, icon: 'school' });
  assert.ok(good.ok);
  if (!good.ok) return;
  assert.deepEqual(good.layer.hook, hook);
  assert.deepEqual(good.problems, []);

  const brief = buildTaskBrief({ taskId: 'ff', tasks, completed: [], journal: [], now })!;
  assert.equal(brief.hook, null);
  const record: AgentRecord = {
    taskId: 'ff', fingerprint: 'x', status: 'done', queuedAt: now.toISOString(), startedAt: null,
    finishedAt: now.toISOString(), error: null, failures: 0, layer: good.layer, doneActions: [], promptVersion: BRIEF_PROMPT_VERSION,
  };
  const mergeCtx = { tasks: new Map(tasks.map((r) => [r.task.id, r])), now };
  assert.deepEqual(mergeAgentLayer(brief, record, mergeCtx).hook, hook);

  // No hook, a hook that is not an object, a hook with no name: the rest of the reply is still used.
  for (const bad of [undefined, 'start here', { ...hook, name: '' }]) {
    const result = validateAgentReply({ ...reply, hook: bad }, ctx);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.layer.hook, null);
    assert.equal(result.layer.steps.length, 2);
  }
  // A layer stored before hooks has no hook field at all.
  const { hook: _dropped, ...old } = good.layer;
  void _dropped;
  assert.equal(mergeAgentLayer(brief, { ...record, layer: old }, mergeCtx).hook, null);
});

test('the prompt asks for the hook, keeps OpenClaw read only outside the journal, and carries what came before', () => {
  const brief = buildTaskBrief({ taskId: 'ff', tasks, completed: [], journal: [], now })!;
  const first = buildBriefAgentPrompt({ brief, task: tasks[0].task, otherTasks: [], now });
  assert.match(first, /READ ONLY/);
  assert.match(first, /no drafts or documents created/);
  assert.match(first, /exists ONLY inside this reply/);
  assert.match(first, /"hook":\{/);
  assert.doesNotMatch(first, /The hook from your last look/);
  const again = buildBriefAgentPrompt({
    brief, task: tasks[0].task, otherTasks: [], now, previousHook: good(),
    userWork: JSON.stringify([{ kind: 'doc', id: 'draft', body: 'Facial recognition fails unevenly, and that matters because' }]),
  });
  assert.match(again, /The hook from your last look/);
  assert.match(again, /Write the Fair Face reflection/);
  assert.match(again, /The work in the task's workspace has moved on from what you started/);
  assert.match(again, /that matters because/);
});
function good() {
  const result = validateAgentReply({ ...reply, hook }, ctx);
  if (!result.ok || !result.layer.hook) throw new Error('the hook should validate');
  return result.layer.hook;
}

test('his version of the started work wins, and OpenClaw’s newer one is offered beside it', () => {
  const letter = (body: string): WorkBlock[] => [{ kind: 'letter', id: 'reply', to: 'Michelle', subject: 'Re: intro call', body }];
  const work = { title: 'Reply', blocks: letter('Thursday works.') };
  assert.equal(resolveWork(null, undefined, 'Task'), null);
  // Untouched: OpenClaw's blocks, and the hash to send back with the first save.
  assert.deepEqual(resolveWork(work, undefined, 'Task'), {
    title: 'Reply', href: null, blocks: work.blocks, edited: false, baseHash: workHash(work.blocks), newer: null, startedAt: null, rev: 0, by: null,
  });
  // Opening the task marks it started without making the work his.
  const opened = nextWorkRecord(undefined, { taskId: 'ff' }, now);
  assert.deepEqual([opened.body, opened.startedAt], [null, now.toISOString()]);
  assert.equal(resolveWork(work, opened, 'Task')?.edited, false);
  // He edits it: his version shows, and a later save keeps when he started.
  const later = new Date(now.getTime() + 60_000);
  const mine = nextWorkRecord(opened, { taskId: 'ff', blocks: letter('Thursday at 1 works for me.'), baseHash: workHash(work.blocks) }, later);
  assert.deepEqual([mine.startedAt, mine.updatedAt], [now.toISOString(), later.toISOString()]);
  const shown = resolveWork(work, mine, 'Task')!;
  assert.deepEqual([shown.blocks, shown.edited, shown.newer], [letter('Thursday at 1 works for me.'), true, null]);
  // OpenClaw refills with a different draft: his still shows, the new one is offered.
  const refilled = resolveWork({ ...work, blocks: letter('Thursday at 1 PM is great.') }, mine, 'Task')!;
  assert.deepEqual([refilled.blocks, refilled.newer], [letter('Thursday at 1 works for me.'), letter('Thursday at 1 PM is great.')]);
  // Taking OpenClaw's version drops his and keeps the started mark.
  const reset = nextWorkRecord(mine, { taskId: 'ff', reset: true }, later);
  assert.deepEqual([reset.body, reset.startedAt], [null, now.toISOString()]);
  // The task has no hook any more but he wrote something: it is still shown. A record that cannot be read is not.
  assert.deepEqual(resolveWork(null, mine, 'Task')?.blocks, letter('Thursday at 1 works for me.'));
  assert.equal(resolveWork(null, { ...mine, body: '{not json' }, 'Task'), null);
});

test('generic links are course homes, list pages and front pages, not the item itself', () => {
  for (const href of [
    'https://rutgers.instructure.com/courses/408919',
    'https://rutgers.instructure.com/courses/408919/',
    'https://rutgers.instructure.com/courses/408919/assignments',
    'https://rutgers.instructure.com/courses/408919/modules',
    'https://www.gradescope.com/courses/123456',
    'https://jobs.ashbyhq.com/',
    'https://example.com',
  ]) assert.equal(isGenericLink(href), true, href);
  for (const href of [
    'https://rutgers.instructure.com/courses/408919/assignments/4589249',
    'https://rutgers.instructure.com/courses/408919/discussion_topics/4960575',
    'https://rutgers.instructure.com/courses/408919/modules/items/15025858',
    'https://rutgers.instructure.com/courses/408919/pages/homework-3',
    'https://docs.google.com/spreadsheets/d/1zP0/edit',
    'https://example.com/?q=apply',
    '/jobs?application=8bad278e',
    undefined,
  ]) assert.equal(isGenericLink(href), false, String(href));
  assert.equal(isCanvasItemLink('https://rutgers.instructure.com/courses/1/assignments/2'), true);
  assert.equal(isCanvasItemLink('https://rutgers.instructure.com/courses/1/assignments'), false);
  assert.equal(isCanvasItemLink('https://example.com/courses/1/assignments/2'), false);
});

// Regression HW3 (Oct 17): synced from Canvas with only a title, so the rules could only offer the course
// home. OpenClaw read the assignment, but its link never reached the Start here button.
test('OpenClaw\'s assignment page replaces the rules\' course-home fallback as Start here', () => {
  const course = 'https://rutgers.instructure.com/courses/408919';
  const assignment = `${course}/assignments/4589249`;
  const hwTasks: BriefTaskRef[] = [
    t('hw3', '[Regression] Homework 3 - MLR, Model Building, Variable Selection', { dueDate: '2026-10-09', dueTimeStart: '23:59' }),
    t('cu', '[Regression] Catch up on 10/6 lecture (missed)', { notesMarkdown: `- [Slides](${course}/modules/items/1)` }),
  ];
  const brief = buildTaskBrief({ taskId: 'hw3', tasks: hwTasks, completed: [], journal: [], now })!;
  assert.equal(brief.next?.href, course);
  const prompt = buildBriefAgentPrompt({ brief, task: hwTasks[0].task, otherTasks: [], now });
  assert.match(prompt, /"fallback":"only a course\/site home; replace it"/);
  assert.match(prompt, /most direct page/);

  const hwCtx = { taskId: 'hw3', openTaskIds: new Set(['hw3', 'cu']), today: '2026-10-08' };
  const mergeWith = (r: Record<string, unknown>) => {
    const checked = validateAgentReply({ summary: 'Read HW3 on Canvas.', ...r }, hwCtx);
    assert.ok(checked.ok);
    if (!checked.ok) throw new Error('unreachable');
    return mergeAgentLayer(brief, {
      taskId: 'hw3', fingerprint: 'x', status: 'done', queuedAt: now.toISOString(), startedAt: null,
      finishedAt: now.toISOString(), error: null, failures: 0, layer: checked.layer, doneActions: [],
    }, { tasks: new Map(hwTasks.map((r) => [r.task.id, r])), now });
  };
  const link = { label: 'Homework 3 - MLR', href: assignment, kind: 'canvas', src: 'canvas' };

  // OpenClaw names the assignment page as next: it wins.
  let m = mergeWith({ next: { label: 'Open Homework 3', detail: 'PDF and datasets are attached.', href: assignment, src: 'canvas' }, links: [link] });
  assert.equal(m.next?.href, assignment);
  assert.equal(m.next?.oc, true);
  assert.deepEqual(m.links.map((l) => l.href), [assignment, course], 'the course page goes last');

  // OpenClaw left next out (the rules seemed to have one), but found the page: it is promoted.
  m = mergeWith({ next: null, links: [link] });
  assert.equal(m.next?.label, 'Open it on Canvas');
  assert.equal(m.next?.href, assignment);

  // A next without a link keeps its words as the first step, on the assignment page.
  m = mergeWith({ next: { label: 'Download the datasets', src: 'canvas' }, links: [link] });
  assert.equal(m.next?.href, assignment);
  assert.equal(m.next?.detail, 'First: Download the datasets');

  // OpenClaw found nothing more direct: the course page stays.
  m = mergeWith({ next: { label: 'Open the course', href: course, src: 'canvas' } });
  assert.equal(m.next?.href, course);
  assert.equal(m.next?.oc, undefined);
});

test('a rule next that already opens the item is never replaced', () => {
  const brief = buildTaskBrief({ taskId: 'ff', tasks: [
    t('ff', '[Data Context] Fair Face', { dueDate: '2026-10-09', notesMarkdown: '- **Canvas:** [Fair Face](https://rutgers.instructure.com/courses/1/assignments/9)' }),
  ], completed: [], journal: [], now })!;
  assert.equal(brief.next?.href, 'https://rutgers.instructure.com/courses/1/assignments/9');
  const checked = validateAgentReply(reply, ctx);
  assert.ok(checked.ok);
  if (!checked.ok) return;
  const merged = mergeAgentLayer(brief, {
    taskId: 'ff', fingerprint: 'x', status: 'done', queuedAt: now.toISOString(), startedAt: null,
    finishedAt: now.toISOString(), error: null, failures: 0, layer: checked.layer, doneActions: [],
  }, { tasks: new Map(tasks.map((r) => [r.task.id, r])), now });
  assert.equal(merged.next?.href, 'https://rutgers.instructure.com/courses/1/assignments/9');
});

test('a task he opens or refreshes is filled ahead of the queue, on the background list or not', () => {
  const open = new Map(tasks.map((r) => [r.task.id, r.task]));
  const later = (ms: number) => new Date(now.getTime() + ms);
  const done = (id: string, rank: number, at: Date): QueuedAgentRecord => ({
    taskId: id, fingerprint: taskFingerprint(open.get(id)!), status: 'done', queuedAt: at.toISOString(), startedAt: at.toISOString(),
    finishedAt: at.toISOString(), error: null, failures: 0, layer: null, doneActions: [], promptVersion: BRIEF_PROMPT_VERSION, rank,
  });

  // The background list is queued in its order; a task that is not on it is left alone.
  const records: Record<string, QueuedAgentRecord> = {};
  queueFills(records, { open, background: ['ff', 'pres'], now });
  assert.deepEqual(Object.values(records).map((r) => [r.taskId, r.status, r.rank]), [['ff', 'queued', 0], ['pres', 'queued', 1]]);

  // Opening a task outside the list queues it first. Opening it again while it waits changes nothing.
  queueFills(records, { open, background: ['ff', 'pres'], opened: 'movie', now });
  assert.equal(records.movie.status, 'queued');
  assert.equal(records.movie.rank, -1);
  const queuedAt = records.movie.queuedAt;
  queueFills(records, { open, background: ['ff', 'pres'], opened: 'movie', now: later(60_000) });
  assert.equal(records.movie.queuedAt, queuedAt);

  // Once filled it is not filled again on the next open, nor by the background, until it is as stale as any other.
  records.movie = done('movie', -1, now);
  queueFills(records, { open, background: ['ff', 'pres'], opened: 'movie', now: later(3600_000) });
  queueFills(records, { open, background: ['ff', 'pres'], now: later(4 * 864e5) });
  assert.equal(records.movie.status, 'done');
  assert.equal(records.movie.rank, -1);
  queueFills(records, { open, background: ['ff', 'pres'], opened: 'movie', now: later(4 * 864e5) });
  assert.equal(records.movie.status, 'queued');

  // Refresh fills a fresh brief again, on the list or off it, but never doubles a fill that is running.
  records.movie = done('movie', -1, now);
  records.dup = { ...done('dup', -1, now), status: 'running' };
  queueFills(records, { open, background: ['ff', 'pres'], force: 'movie', now: later(60_000) });
  queueFills(records, { open, background: ['ff', 'pres'], force: 'dup', now: later(60_000) });
  assert.equal(records.movie.status, 'queued');
  assert.equal(records.dup.status, 'running');

  // An opened task on the list jumps the queue only when it is due a fill; something that is not an open task is never queued.
  records.ff = done('ff', 0, now);
  queueFills(records, { open, background: ['pres', 'ff'], opened: 'ff', now: later(60_000) });
  assert.equal(records.ff.rank, 1);
  queueFills(records, { open, background: ['pres', 'ff'], opened: 'ff', now: later(4 * 864e5) });
  assert.equal(records.ff.rank, -1);
  queueFills(records, { open, background: ['pres', 'ff'], opened: 'job-123', now });
  assert.equal(records['job-123'], undefined);

  // A fill that failed is tried again after its wait wherever the task now ranks, off the list too, keeping its back-off.
  records.movie = { ...done('movie', 69, now), status: 'failed', failures: 3, error: 'OpenClaw couldn’t be reached.' };
  queueFills(records, { open, background: ['ff', 'pres'], now: later(3600_000) });
  assert.equal(records.movie.status, 'failed');
  queueFills(records, { open, background: ['ff', 'pres'], now: later(864e5 + 60_000) });
  assert.equal(records.movie.status, 'queued');
  assert.equal(records.movie.failures, 3);
});
