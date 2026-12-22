import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formMoved, keptWords, MOVED_SHOWN_MS, movedWords, newYorkMs, nextStartMs, showsMoved, stepAsks, stepUndoOf, withStepAsks,
} from '../src/lib/sunrise/step-advance-view';
import type { FormMoved, FormSpec } from '../src/lib/sunrise/form-spec';
import type { ThreadAdvance } from '../src/lib/interviews/thread';
import type { NeedsYouItem } from '../src/lib/task-work';

// Sat Dec 12 2026, 3 PM in New York. The move was made that morning; the meeting is Mon Dec 14, 11:00–11:30.
const NOW = Date.parse('2026-12-12T20:00:00Z');
const MOVE: ThreadAdvance = {
  at: '2026-12-12T14:00:00Z', by: 'openclaw', proof: 'Oracle: your pre-screen is booked for Mon Dec 14 at 11:00 AM ET (confirmation #4471)',
  doneTaskId: 'book', doneText: 'Schedule Oracle pre-screen', doneAt: '2026-12-11T19:31:00-05:00',
  nextTaskId: 'attend', nextText: 'Attend Oracle pre-screen', nextDueDate: '2026-12-14', nextDueTime: '11:00–11:30', undoable: true,
};

const spec = (id: string, extra: Partial<FormSpec> = {}): FormSpec => ({
  id, listType: 'have-to-do', shape: 'pill', icon: 'doc', kind: 'Jobs · task', name: id, next: '', what: '', did: [], say: [id, ''],
  parts: [], ready: false, hasWork: false, filling: false, ...extra,
});
const item = (over: Partial<NeedsYouItem>): NeedsYouItem => ({ id: 'i1', kind: 'done', text: 'It took place.', createdAt: '2026-12-12T01:00:00Z', status: 'pending', ...over });

test('a New York day and clock is the instant it names, on either side of a clock change', () => {
  assert.equal(newYorkMs('2026-12-14', '11:00'), Date.parse('2026-12-14T16:00:00Z'));
  assert.equal(newYorkMs('2026-07-01', '11:00'), Date.parse('2026-07-01T15:00:00Z'));
  assert.ok(Number.isNaN(newYorkMs('soon', '11:00')));
});

test('the next step starts at its start time, or when its day is over if it has no time', () => {
  assert.equal(nextStartMs({ nextDueDate: '2026-12-14', nextDueTime: '11:00–11:30' }), Date.parse('2026-12-14T16:00:00Z'));
  assert.equal(nextStartMs({ nextDueDate: '2026-12-14', nextDueTime: '9:30' }), Date.parse('2026-12-14T14:30:00Z'));
  assert.equal(nextStartMs({ nextDueDate: '2026-12-14' }), Date.parse('2026-12-15T05:00:00Z'));
  assert.ok(Number.isNaN(nextStartMs({})));
});

test('the line shows for a move by OpenClaw or an email until the next step starts, and a week at most', () => {
  assert.equal(showsMoved(MOVE, NOW), true);
  assert.equal(showsMoved({ ...MOVE, by: 'email' }, NOW), true);
  // His own yes needs no receipt; a move that made no next step has nowhere to show it.
  assert.equal(showsMoved({ ...MOVE, by: 'adamya' }, NOW), false);
  assert.equal(showsMoved({ ...MOVE, nextTaskId: undefined }, NOW), false);
  assert.equal(showsMoved(undefined, NOW), false);
  // The meeting has started: the line has done its work.
  assert.equal(showsMoved(MOVE, Date.parse('2026-12-14T15:59:00Z')), true);
  assert.equal(showsMoved(MOVE, Date.parse('2026-12-14T16:00:00Z')), false);
  // A step weeks away: the line goes a week after the move.
  const far = { ...MOVE, nextDueDate: '2027-01-20' };
  assert.equal(showsMoved(far, Date.parse(MOVE.at) + MOVED_SHOWN_MS - 1), true);
  assert.equal(showsMoved(far, Date.parse(MOVE.at) + MOVED_SHOWN_MS + 1), false);
  // A step with a day and no time keeps its line through that day.
  const day = { ...MOVE, nextDueTime: undefined };
  assert.equal(showsMoved(day, Date.parse('2026-12-14T23:00:00Z')), true);
  assert.equal(showsMoved(day, Date.parse('2026-12-15T05:00:00Z')), false);
});

test('the line says who marked which step done, with the proof clipped; an email says only that', () => {
  const words = movedWords(MOVE);
  assert.match(words, /^OpenClaw marked “Schedule Oracle pre-screen” done · Oracle: your pre-screen is booked/);
  assert.ok(words.endsWith('…'));
  assert.ok(words.length < 130);
  assert.equal(movedWords({ ...MOVE, by: 'email', proof: 'Interview confirmed' }), 'From the employer’s email: “Schedule Oracle pre-screen” done');
  assert.equal(movedWords({ ...MOVE, doneText: '[Jobs] Schedule Oracle pre-screen', proof: '' }), 'OpenClaw marked “Schedule Oracle pre-screen” done');
});

test('a move by his own yes puts nothing on the form', () => {
  assert.equal(formMoved('L1', { ...MOVE, by: 'adamya' }), null);
  assert.deepEqual(formMoved('L1', MOVE), {
    listingId: 'L1', by: 'openclaw', at: MOVE.at, doneText: MOVE.doneText, proof: MOVE.proof, undoable: true, nextDueDate: '2026-12-14', nextDueTime: '11:00–11:30',
  });
});

test('only a pending "this step took place" question is asked on the step, the oldest one first', () => {
  const step = { taskId: 'book', completedAt: '2026-12-12T00:31:00Z', next: { text: 'Attend Oracle pre-screen', dueDate: '2026-12-14', dueTimeStart: '11:00', dueTimeEnd: '11:30' } };
  const asks = stepAsks([
    { taskId: 'job-L1', items: [
      item({ id: 'a', text: 'Schedule Oracle pre-screen took place: Dec 11, 7:31 PM. Next: Attend Oracle pre-screen, Mon, Dec 14, 11:00 AM–11:30 AM.', step }),
      item({ id: 'b', step }),
      item({ id: 'c', kind: 'question', step: { taskId: 'other', completedAt: '' } }),
      item({ id: 'd', status: 'declined', step: { taskId: 'gone', completedAt: '' } }),
      item({ id: 'e' }),
    ] },
  ]);
  assert.deepEqual(Object.keys(asks), ['book']);
  assert.deepEqual(asks.book, { workId: 'job-L1', itemId: 'a', text: asks.book.text, next: 'Attend Oracle pre-screen' });
  assert.deepEqual(stepAsks(undefined), {});
});

test('the sky gets the questions and the lines still showing, and the same forms when nothing changes', () => {
  const moved: FormMoved = formMoved('L1', MOVE)!;
  const forms = { book: spec('book'), attend: spec('attend', { moved }) };
  assert.equal(withStepAsks(forms, {}, NOW), forms);
  const asked = withStepAsks(forms, { book: { workId: 'job-L1', itemId: 'a', text: 'Took place?' } }, NOW);
  assert.notEqual(asked, forms);
  assert.deepEqual(asked.book.ask, { workId: 'job-L1', itemId: 'a', text: 'Took place?' });
  assert.equal(asked.attend, forms.attend);
  // Once the meeting has started, its line is gone from the sky.
  const later = withStepAsks(forms, {}, Date.parse('2026-12-14T16:05:00Z'));
  assert.equal(later.attend.moved, undefined);
  assert.equal(later.book, forms.book);
});

test('a yes that also made the next step is undone as one move; a yes that only marked it done keeps its receipt', () => {
  const receipt = { taskId: 'book', listType: 'have-to-do', completedAt: '2026-12-12T00:31:00Z' };
  assert.deepEqual(stepUndoOf('job-L1', { receipt, advanced: { doneTaskId: 'book', nextTaskId: 'attend' } }, 'Attend Oracle pre-screen'), {
    url: '/api/jobs/thread/advance/undo', body: { listingId: 'L1' }, doneTaskId: 'book', said: 'Done: the step. Next: Attend Oracle pre-screen.',
  });
  // The step was already done by hand: still the move is what is taken back.
  assert.deepEqual(stepUndoOf('job-L1', { advanced: { doneTaskId: 'book', nextTaskId: null } }), {
    url: '/api/jobs/thread/advance/undo', body: { listingId: 'L1' }, doneTaskId: 'book', said: 'Done: the step.',
  });
  assert.deepEqual(stepUndoOf('job-L1', { receipt }), { url: '/api/tasks/done-at/undo', body: receipt, doneTaskId: 'book', said: 'Done: the step.' });
  assert.deepEqual(stepUndoOf('book', { receipt, advanced: { doneTaskId: 'book', nextTaskId: 'attend' } }), { url: '/api/tasks/done-at/undo', body: receipt, doneTaskId: 'book', said: 'Done: the step.' });
  assert.equal(stepUndoOf('job-L1', {}), null);
  assert.equal(stepUndoOf('job-L1', undefined), null);
});

test('what an Undo left standing, and a wait his yes could not keep, are said', () => {
  assert.equal(keptWords({ data: { kept: '“Walk through” stays, because it was changed since' } }), '. “Walk through” stays, because it was changed since.');
  assert.equal(keptWords({ data: {} }), '');
  const waitDropped = 'The wait on Dana is not kept: you took this back from OpenClaw';
  assert.equal(stepUndoOf('job-x', { advanced: { doneTaskId: 'a', nextTaskId: null, waitDropped } })?.said, `Done: the step. ${waitDropped}.`);
});
