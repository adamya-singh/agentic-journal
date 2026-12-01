import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Task } from '../src/lib/types';
import type { FarSideFile } from '../src/lib/far-side/types';
import { buildFarSide, farDomain, ruleSlice } from '../src/lib/far-side/build';
import { DEFAULT_SLICES, UNPLACED_SLICE } from '../src/lib/far-side/types';
import { PERMANENT_TRACKS, readWantTracks } from '../src/lib/want-tracks';

// The far side as the page sees it: which tasks, which slice, which order. Pure, so no temp dir.
const now = new Date(2026, 10, 30, 12, 0);
const fresh = (over: Partial<FarSideFile> = {}): FarSideFile => ({
  version: 1, slices: DEFAULT_SLICES.map((s) => ({ ...s })), places: {}, head: [], origin: {}, withdrawn: {}, requests: [],
  rankFailures: {}, meta: { rankRuns: null, lastCompassPeriod: null, headKey: null }, ...over,
});
const t = (id: string, text: string, over: Partial<Task> = {}): Task => ({ id, text, ...over });
const place = (slice: string, score: number, why = 'w') => ({ score, slice, why, fingerprint: 'f', at: now.toISOString() });
const build = (haveToDo: Task[], wantToDo: Task[], file = fresh(), currentRanks: Record<string, number> = {}) =>
  buildFarSide({ haveToDo, wantToDo, file, currentRanks, wantTracks: PERMANENT_TRACKS, now });

const OA_NOTES = '**Deadline:** not stated\n**Invited:** Mon, Nov 24, 2026, 3:15 PM';

describe('the domain', () => {
  test('open, non-daily, no due date and no implied OA date; a task under an open parent is carried by it', () => {
    const have = [
      t('a', 'Email the landlord'),
      t('due', 'Pay rent', { dueDate: '2026-12-01' }),
      t('done', 'Old thing', { completed: true }),
      t('daily', 'Read', { isDaily: true }),
      t('oa', 'Complete Acme OA', { notesMarkdown: OA_NOTES }),
      t('parent', 'Move out', { childTasks: [t('kid', 'Pack books'), t('kid-due', 'Return keys', { dueDate: '2026-12-20' })] }),
      // The lists as they are stored: flat, a child naming its parent.
      t('list', 'grocery list'),
      t('item', 'buy apples', { parentTaskId: 'list' }),
      t('orphan', 'buy tape', { parentTaskId: 'done' }),
      t('lost', 'buy string', { parentTaskId: 'nobody' }),
      t('dated', 'Final project', { dueDate: '2026-12-11' }),
      t('part', 'Write the report', { parentTaskId: 'dated' }),
    ];
    const want = [t('w1', '[Recharge] Climb'), t('w-oa', 'Some OA', { notesMarkdown: OA_NOTES })];
    const domain = farDomain(have, want);
    assert.deepEqual(domain.map((e) => [e.task.id, e.listType, e.index]), [
      ['a', 'have-to-do', 0], ['parent', 'have-to-do', 1], ['list', 'have-to-do', 2],
      // A parent that is finished or gone carries nothing: its tasks stand on their own again.
      ['orphan', 'have-to-do', 3], ['lost', 'have-to-do', 4],
      ['w1', 'want-to-do', 0], ['w-oa', 'want-to-do', 1],
    ]);
    // A want-to-do's OA notes do not give it a date (today's side reads implied dates on have-to-do only).
    assert.deepEqual(build(have, want).tasks.map((x) => x.id).sort(), ['a', 'list', 'lost', 'orphan', 'parent', 'w-oa', 'w1']);
  });
});

describe('slices', () => {
  test('a task with no place gets its slice by rule', () => {
    const tracks = readWantTracks({ tracks: [{ name: 'Level Up', projects: ['cs336'] }] });
    const slice = (task: Task, listType: 'have-to-do' | 'want-to-do', file = fresh()) => ruleSlice({ task, listType }, file, tracks);
    assert.equal(slice(t('1', '[Recharge] Climb'), 'want-to-do'), 'recharge');
    assert.equal(slice(t('2', '[MLE] Read the paper'), 'want-to-do'), 'level-up');
    assert.equal(slice(t('3', 'Lecture 4', { projects: ['CS336'] }), 'want-to-do'), 'level-up');
    assert.equal(slice(t('4', '[Cooking] Try ramen'), 'want-to-do'), 'life');
    assert.equal(slice(t('5', 'Buy socks'), 'want-to-do'), 'life');
    assert.equal(slice(t('6', 'Follow up on the Acme recruiter'), 'have-to-do'), 'career');
    assert.equal(slice(t('7', '[Stat Learning] Read chapter 3'), 'have-to-do'), 'fluidA');
    assert.equal(slice(t('8', 'Renew passport'), 'have-to-do'), 'life');
    // fluidA unclaimed: course tasks go to Life.
    const unclaimed = fresh({ slices: DEFAULT_SLICES.map((s) => (s.key === 'fluidA' ? { ...s, name: '', about: '' } : { ...s })) });
    assert.equal(slice(t('7', '[Stat Learning] Read chapter 3'), 'have-to-do', unclaimed), 'life');
    // A damaged file without Life.
    assert.equal(slice(t('8', 'Renew passport'), 'have-to-do', fresh({ slices: [] })), UNPLACED_SLICE);
  });

  test('a place counts only while its slice exists and is claimed; the view lists claimed slices in order', () => {
    const file = fresh({
      slices: DEFAULT_SLICES.map((s) => ({ ...s })).filter((s) => s.key !== 'build'),
      places: { a: place('career', 80, 'move the bet'), b: place('build', 90), c: place('fluidB', 70) },
      origin: {
        a: { by: 'openclaw', key: 'k', source: 's', createdAt: 't' },
        b: { by: 'openclaw', key: 'k2', source: 's', createdAt: 't', approvedAt: 't' },
      },
    });
    const view = build([t('a', 'Ping Jane', { projects: ['jobs', 'net'] }), t('b', 'Ship the bot'), t('c', 'Solder the arm')], [], file);
    assert.deepEqual(view.slices.map((s) => s.key), ['career', 'level-up', 'fluidA', 'recharge', 'life']);
    const [a, b, c] = ['a', 'b', 'c'].map((id) => view.tasks.find((x) => x.id === id)!);
    assert.deepEqual(a, { id: 'a', listType: 'have-to-do', title: 'Ping Jane', short: 'Ping Jane', slice: 'career', project: 'jobs', placed: true, theirs: true, score: 80, why: 'move the bet' });
    assert.deepEqual([b.placed, b.slice, b.score, b.why, b.theirs], [false, 'life', null, '', false]);
    assert.deepEqual([c.placed, c.slice], [false, 'life']);
    assert.equal('project' in b, false);
  });
});

describe('the slice request', () => {
  test('the view carries the open request, or null', () => {
    assert.equal(build([], []).request, null);
    const req = (id: string, status: 'open' | 'accepted' | 'declined') => ({ id, sliceKey: 'life', name: 'Home', about: 'a', why: 'w', at: 't', status });
    assert.equal(build([], [], fresh({ requests: [req('fr_1', 'declined')] })).request, null);
    const file = fresh({ requests: [req('fr_1', 'declined'), req('fr_2', 'open')] });
    const view = build([], [], file);
    assert.equal(view.request?.id, 'fr_2');
    view.request!.name = 'changed';
    assert.equal(file.requests[1].name, 'Home', 'a copy');
  });
});

describe('the order', () => {
  test('head first in head order, then score, then unplaced; ties by Current rank, then index, lists interleaved', () => {
    const have = ['h0', 'h1', 'h2', 'h3', 'h4'].map((id) => t(id, `Have ${id}`));
    const want = ['w0', 'w1', 'w2', 'w3'].map((id) => t(id, `Want ${id}`));
    const file = fresh({
      head: ['h3', 'w0', 'gone', 'h4'],          // h4 has no place, so it does not lead
      places: { h3: place('life', 10), w0: place('life', 20), h0: place('life', 60), h1: place('life', 60), w1: place('life', 60), h2: place('life', 90) },
    });
    const ids = build(have, want, file, { w1: 0, h1: 3, w3: 1 }).tasks.map((x) => x.id);
    assert.deepEqual(ids, [
      'h3', 'w0',             // the head
      'h2',                   // 90
      'w1', 'h1', 'h0',       // 60: Current rank 0, rank 3, then unranked
      'w3',                   // unplaced, Current rank 1
      'w2', 'h4',             // unplaced, unranked: index 2 before index 4
    ]);
  });

  test('unplaced and unranked tasks interleave by their index in their own list, have-to-do first on a tie', () => {
    const have = ['a0', 'a1', 'a2'].map((id) => t(id, id));
    const want = ['b0', 'b1'].map((id) => t(id, id));
    assert.deepEqual(build(have, want).tasks.map((x) => x.id), ['a0', 'b0', 'a1', 'b1', 'a2']);
  });
});
