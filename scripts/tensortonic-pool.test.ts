import test from 'node:test';
import assert from 'node:assert/strict';
import type { Difficulty } from '../src/lib/practice/types.ts';
import { POOL } from '../src/lib/tensortonic/pool.ts';
import { TOPIC_IDS } from '../src/lib/tensortonic/topics.ts';

// The real TensorTonic pool (pool.ts, generated from the site's problem pages): its shape, not its judgments.
const TOOLS = new Set(['NumPy', 'PyTorch', 'JAX', 'CUDA', 'Triton', 'SQL', 'Pandas']);

test('the pool has every problem on the site, each slug once and well formed', () => {
  assert.equal(POOL.length, 857);
  const slugs = POOL.map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/, s);
  for (const p of POOL) assert.ok(p.title.trim().length > 0, p.slug);
});

test('every problem has 1 to 4 known topics, no repeats, and no number or list', () => {
  for (const p of POOL) {
    assert.ok(p.topics.length >= 1 && p.topics.length <= 4, p.slug);
    assert.equal(new Set(p.topics).size, p.topics.length, p.slug);
    for (const t of p.topics) assert.ok(TOPIC_IDS.includes(t), `${p.slug}: ${t}`);
    assert.equal(p.number, null, p.slug);
    assert.deepEqual(p.lists, [], p.slug);
    assert.ok(['easy', 'medium', 'hard'].includes(p.difficulty), p.slug);
    assert.equal(typeof p.paid, 'boolean', p.slug);
    if (p.tool !== undefined) assert.ok(TOOLS.has(p.tool), `${p.slug}: ${p.tool}`);
  }
});

test('order runs 0..n-1 within each main topic, and the file is grouped by main topic in that order', () => {
  const seen: string[] = [];
  const next = new Map<string, number>();
  for (const p of POOL) {
    const main = p.topics[0]!;
    if (seen.at(-1) !== main) {
      assert.ok(!seen.includes(main), `${main} appears in two groups`);
      seen.push(main);
    }
    assert.equal(p.order, next.get(main) ?? 0, p.slug);
    next.set(main, p.order + 1);
  }
  assert.deepEqual(seen, TOPIC_IDS.filter((t) => next.has(t)));
});

test('every topic has free problems to pick from: at least 10, some easy and some medium', () => {
  // The floor the data gives. Thin spots: tensors, linear algebra and probability have no free hard problem,
  // inference has one free easy, transformers two.
  for (const t of TOPIC_IDS) {
    const free = POOL.filter((p) => p.topics[0] === t && !p.paid);
    const by = (d: Difficulty) => free.filter((p) => p.difficulty === d).length;
    assert.ok(free.length >= 10, `${t}: ${free.length} free`);
    assert.ok(by('easy') >= 1, `${t}: no free easy`);
    assert.ok(by('medium') >= 5, `${t}: ${by('medium')} free medium`);
  }
});

test('both free and Pro problems are in the pool', () => {
  const paid = POOL.filter((p) => p.paid).length;
  assert.ok(paid > 300 && POOL.length - paid > 300);
});
