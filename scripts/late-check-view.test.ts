// How the sky words OpenClaw's check on an overdue task, which check a task shows, and which tasks come first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lateAcceptLabel,
  lateAnyThinking,
  lateCheckFor,
  lateCheckedIds,
  lateVerdictLine,
  proposedFirst,
  type LateCheckRef,
} from '../src/lib/sunrise/late-check-view';

const rec = (taskId: string, status: LateCheckRef['status'], createdAt: string): LateCheckRef => ({ taskId, status, createdAt });

test('each verdict is one plain sentence', () => {
  const at = new Date(2026, 10, 18, 21, 12).toISOString();
  assert.equal(lateVerdictLine({ verdict: 'done', completedAt: at }), 'Looks done Wed Nov 18, 9:12 PM.');
  assert.equal(lateVerdictLine({ verdict: 'let-go' }), 'No longer worth doing.');
  assert.equal(lateVerdictLine({ verdict: 'new-date', dueDate: '2026-12-04' }), 'Still worth doing; aim for Fri Dec 4.');
  assert.equal(lateVerdictLine({ verdict: 'keep' }), 'Still matters; nothing found that changes it.');
});

test('Accept says what it will do', () => {
  assert.equal(lateAcceptLabel({ verdict: 'done' }), 'Mark done');
  assert.equal(lateAcceptLabel({ verdict: 'let-go' }), 'Let go');
  assert.equal(lateAcceptLabel({ verdict: 'new-date', dueDate: '2026-12-04' }), 'Move to Fri Dec 4');
  assert.equal(lateAcceptLabel({ verdict: 'keep' }), 'Keep it');
});

test('a task shows its newest check, and none once declined', () => {
  const records = [rec('a', 'failed', '2026-11-28T10:00:00Z'), rec('a', 'proposed', '2026-11-29T10:00:00Z'), rec('b', 'declined', '2026-11-29T10:00:00Z')];
  assert.equal(lateCheckFor(records, 'a')?.status, 'proposed');
  assert.equal(lateCheckFor(records, 'b'), null);
  assert.equal(lateCheckFor(records, 'c'), null);
});

test('tasks with a proposal waiting are counted and listed first, the rest in order', () => {
  const records = [rec('b', 'proposed', '1'), rec('c', 'thinking', '1'), rec('d', 'proposed', '1'), rec('x', 'proposed', '1')];
  const checked = lateCheckedIds(records, ['a', 'b', 'c', 'd']);
  assert.deepEqual([...checked].sort(), ['b', 'd']);
  assert.deepEqual(proposedFirst([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], checked).map((t) => t.id), ['b', 'd', 'a', 'c']);
  assert.equal(lateAnyThinking(records), true);
  assert.equal(lateAnyThinking(records.filter((r) => r.status !== 'thinking')), false);
});
