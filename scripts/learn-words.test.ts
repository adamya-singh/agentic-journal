// The words a learning card is read in on the Learn page and in its workspace (components/learn/words.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWords, dateWords, deadlineWords, minutesWords, originWords, readinessPercent, readinessWords, solvedWords, sourcesWords } from '../src/components/learn/words.ts';

test('a deadline reads as he would say it', () => {
  assert.equal(dateWords('2026-12-15'), 'Tue Dec 15');
  assert.deepEqual(deadlineWords('2026-12-15', 11), { text: '11 days left · Tue Dec 15', tone: 'far' });
  assert.deepEqual(deadlineWords('2026-12-15', 3), { text: '3 days left · Tue Dec 15', tone: 'near' });
  assert.deepEqual(deadlineWords('2026-12-15', 1), { text: 'tomorrow · Tue Dec 15', tone: 'near' });
  assert.deepEqual(deadlineWords('2026-12-15', 0), { text: 'today', tone: 'today' });
  assert.deepEqual(deadlineWords('2026-12-15', -1), { text: 'yesterday', tone: 'past' });
  assert.deepEqual(deadlineWords('2026-12-15', -3), { text: '3 days ago', tone: 'past' });
  assert.equal(deadlineWords(null, null), null);
  assert.equal(deadlineWords('2026-12-15', null), null);
});

test('readiness in words and as a whole percent', () => {
  assert.equal(readinessWords(null), 'not measured yet');
  assert.equal(readinessWords(0), 'not started');
  assert.equal(readinessWords(12), 'early days');
  assert.equal(readinessWords(55), 'getting there');
  assert.equal(readinessWords(80), 'nearly there');
  assert.equal(readinessWords(95), 'ready');
  assert.equal(readinessPercent(null), 0);
  assert.equal(readinessPercent(61.6), 62);
  assert.equal(readinessPercent(140), 100);
});

test("an item's origin, time and sources", () => {
  assert.equal(originWords('source'), 'from your material');
  assert.equal(originWords('variation'), 'a variation of your material');
  assert.equal(originWords('new'), '');
  assert.equal(minutesWords(4), 'about 4 min');
  assert.equal(minutesWords(null), '');
  assert.equal(sourcesWords([{ label: 'Practice exam, PC2(a)' }, { label: 'Lecture 3, slide 29', page: 29 }, { label: 'Notes', page: 4 }]), 'Practice exam, PC2(a) · Lecture 3, slide 29 · Notes, p. 4');
  assert.equal(countWords(3, 41), '3 tried today · 41 left');
  assert.equal(solvedWords(4, 12, 0), '4 of 12 solved');
  assert.equal(solvedWords(4, 12, 2), '4 of 12 solved · 2 today');
});
