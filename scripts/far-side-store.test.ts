import assert from 'node:assert/strict';
import { before, beforeEach, describe, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FarSideFile } from '../src/lib/far-side/types';

// tasks/far-side.json: tolerant reads, the lock, and the helpers the routes and the CLI call.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-far-side-store-'));
const tasksDir = path.join(root, 'backend', 'tasks');
process.env.BACKEND_DATA_DIR = path.join(root, 'backend');

let store: typeof import('../src/lib/far-side/store');
let types: typeof import('../src/lib/far-side/types');

const noon = new Date(2026, 10, 30, 12, 0);
const file = () => path.join(tasksDir, 'far-side.json');
const place = (slice: string, score = 50) => ({ score, slice, why: 'x', fingerprint: 'f', at: noon.toISOString() });

before(async () => {
  store = await import('../src/lib/far-side/store');
  types = await import('../src/lib/far-side/types');
});

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(tasksDir, { recursive: true });
});

describe('reading', () => {
  test('a missing or malformed file reads as a fresh one with the default slices', () => {
    const fresh = store.readFarSide();
    assert.equal(fresh.version, 1);
    assert.deepEqual(fresh.slices.map((s) => s.key), ['career', 'build', 'level-up', 'fluidA', 'fluidB', 'recharge', 'life']);
    assert.deepEqual(fresh.slices.filter((s) => s.fluid).map((s) => [s.key, s.name]), [['fluidA', 'School · Fall 2026'], ['fluidB', '']]);
    assert.deepEqual({ ...fresh, slices: [] }, {
      version: 1, slices: [], places: {}, head: [], origin: {}, withdrawn: {}, requests: [], rankFailures: {},
      meta: { rankRuns: null, lastCompassPeriod: null, headKey: null },
    });
    writeFileSync(file(), '{ not json');
    assert.equal(store.readFarSide().slices.length, 7);
    writeFileSync(file(), '[1,2,3]');
    assert.equal(store.readFarSide().slices.length, 7);
    // The defaults are copies: changing a read never changes the constant.
    store.readFarSide().slices[0].name = 'changed';
    assert.equal(types.DEFAULT_SLICES[0].name, 'Career');
  });

  test('bad entries and unknown fields are dropped; scores clamped', () => {
    writeFileSync(file(), JSON.stringify({
      version: 7, extra: true,
      slices: [{ key: 'career', name: 'Career', about: 'a', fluid: false, since: 's', junk: 1 }, { key: 'career', name: 'dup' }, { name: 'no key' }],
      places: { a: { score: 140, slice: 'career', why: 'w', fingerprint: 'f', at: 't', extra: 1 }, b: { score: 'high', slice: 'career' }, c: { score: 3 } },
      head: ['a', 'a', 4, 'b'],
      origin: {
        x: { by: 'openclaw', key: 'k', source: 'x-bookmark', createdAt: 't', post: { author: 'A', handle: 'h', text: 't', url: 'u' }, junk: 1 },
        y: { by: 'someone', key: 'k', source: 's', createdAt: 't' },
      },
      withdrawn: { k2: { at: 't', why: 'done' } },
      requests: [{ id: 'fr_1', sliceKey: 'life', status: 'maybe' }, { id: 'fr_2', sliceKey: 'life', name: 'n', about: 'a', why: 'w', at: 't', status: 'open' }],
      rankFailures: { a: 2, b: -1, c: 'x' },
      meta: { rankRuns: { day: '2026-11-30', count: 3, lastAt: 't' }, lastCompassPeriod: 'p', headKey: 'a', other: 1 },
    }));
    const d = store.readFarSide();
    assert.deepEqual(d.slices, [{ key: 'career', name: 'Career', about: 'a', fluid: false, since: 's' }]);
    assert.deepEqual(d.places, { a: { score: 100, slice: 'career', why: 'w', fingerprint: 'f', at: 't' } });
    assert.deepEqual(d.head, ['a', 'b']);
    assert.deepEqual(Object.keys(d.origin), ['x']);
    assert.deepEqual(d.origin.x, { by: 'openclaw', key: 'k', source: 'x-bookmark', createdAt: 't', post: { author: 'A', handle: 'h', text: 't', url: 'u' } });
    assert.deepEqual(d.requests.map((r) => r.id), ['fr_2']);
    assert.deepEqual(d.rankFailures, { a: 2 });
    assert.deepEqual(d.meta, { rankRuns: { day: '2026-11-30', count: 3, lastAt: 't' }, lastCompassPeriod: 'p', headKey: 'a' });
    assert.equal(d.version, 1);
  });
});

describe('writing', () => {
  test('mutateFarSide writes atomically, returns what the change returns, and writes nothing when it throws', () => {
    const n = store.mutateFarSide((d) => { d.places.t = place('life'); return 42; });
    assert.equal(n, 42);
    assert.equal(JSON.parse(readFileSync(file(), 'utf8')).places.t.slice, 'life');
    assert.throws(() => store.mutateFarSide((d) => { d.places.u = place('life'); throw new Error('no'); }), /no/);
    assert.equal(store.readFarSide().places.u, undefined);
    assert.equal(existsSync(`${file()}.lock`), false);
  });

  test('a lock left by a dead holder is taken over and released after the write', () => {
    // (A live holder is waited on for up to ~5 s and then refused with a 503; not exercised here to keep this fast.)
    writeFileSync(`${file()}.lock`, `999999999 not-this-boot 1`);
    store.mutateFarSide((d) => { d.head = ['a']; });
    assert.deepEqual(store.readFarSide().head, ['a']);
    assert.equal(existsSync(`${file()}.lock`), false);
  });
});

describe('helpers', () => {
  test('approveTask sets approvedAt once; a task OpenClaw did not write is left alone', () => {
    assert.equal(store.approveTask('nope', noon), null);
    assert.equal(existsSync(file()), false);
    store.mutateFarSide((d) => { d.origin.t = { by: 'openclaw', key: 'k', source: 'noticed', createdAt: noon.toISOString() }; });
    assert.equal(store.approveTask('t', noon)?.approvedAt, noon.toISOString());
    assert.equal(store.approveTask('t', new Date(noon.getTime() + 1000))?.approvedAt, noon.toISOString());
  });

  test('setFluidSlice names only fluid slices; a new name sends its tasks back to be ranked', () => {
    store.mutateFarSide((d) => { d.places.a = place('fluidA'); d.places.b = place('life'); d.head = ['a', 'b']; });
    assert.throws(() => store.setFluidSlice('career', 'Jobs', 'x', noon), /not a fluid one/);
    assert.throws(() => store.setFluidSlice('nope', 'Jobs', 'x', noon), /No slice/);
    const same = store.setFluidSlice('fluidA', 'School · Fall 2026', 'Closing out the term.', noon);
    assert.equal(same.about, 'Closing out the term.');
    assert.ok(store.readFarSide().places.a, 'an about-only change keeps places');
    const b = store.setFluidSlice('fluidB', '  Robotics ', 'The SO-ARM build.', noon);
    assert.deepEqual(b, { key: 'fluidB', name: 'Robotics', about: 'The SO-ARM build.', fluid: true, since: noon.toISOString() });
    store.setFluidSlice('fluidA', 'Spring 2027', 'The new term.', noon);
    const d = store.readFarSide();
    assert.equal(d.places.a, undefined);
    assert.ok(d.places.b);
    assert.deepEqual(d.head, ['b']);
    assert.equal(d.slices.find((s) => s.key === 'fluidA')!.fluid, true);
    assert.throws(() => store.setFluidSlice('fluidB', 'Named', '', noon), /about line/);
  });

  test('slice requests: one open at a time, never for a fluid slice; accepted renames the slice and re-ranks its tasks', () => {
    store.mutateFarSide((d) => { d.places.a = place('life'); d.places.b = place('career'); d.head = ['a', 'b']; });
    assert.throws(() => store.addSliceRequest({ sliceKey: 'fluidB', name: 'n', about: 'a', why: 'w' }, noon), /fluid/);
    assert.throws(() => store.addSliceRequest({ sliceKey: 'nope', name: 'n', about: 'a', why: 'w' }, noon), /No slice/);
    assert.throws(() => store.addSliceRequest({ sliceKey: 'life', name: '', about: 'a', why: 'w' }, noon), /needs a name/);
    const r = store.addSliceRequest({ sliceKey: 'life', name: 'Home', about: 'The new flat.', why: 'He moved.' }, noon);
    assert.match(r.id, /^fr_[0-9a-f]{8}$/);
    assert.equal(r.status, 'open');
    assert.throws(() => store.addSliceRequest({ sliceKey: 'build', name: 'n', about: 'a', why: 'w' }, noon), (e: unknown) => e instanceof store.FarSideError && e.status === 409);
    assert.equal(store.readFarSide().requests.length, 1);

    const later = new Date(noon.getTime() + 60_000);
    assert.equal(store.resolveSliceRequest(r.id, true, later).status, 'accepted');
    const d = store.readFarSide();
    assert.deepEqual(d.slices.find((s) => s.key === 'life'), { key: 'life', name: 'Home', about: 'The new flat.', fluid: false, since: later.toISOString() });
    assert.equal(d.places.a, undefined);
    assert.ok(d.places.b);
    assert.deepEqual(d.head, ['b']);
    assert.throws(() => store.resolveSliceRequest(r.id, false, later), /already accepted/);
    assert.throws(() => store.resolveSliceRequest('fr_none', false, later), /No slice request/);

    const r2 = store.addSliceRequest({ sliceKey: 'build', name: 'Ship', about: 'Shipping.', why: 'w' }, later);
    assert.equal(store.resolveSliceRequest(r2.id, false, later).status, 'declined');
    assert.equal(store.readFarSide().slices.find((s) => s.key === 'build')!.name, 'Build');
    assert.ok(store.readFarSide().places.b);
  });

  test('pruneFarSide forgets places, head and failures of gone tasks, keeps origins, and writes only when needed', () => {
    store.mutateFarSide((d: FarSideFile) => {
      d.places.a = place('life'); d.places.gone = place('life');
      d.head = ['gone', 'a'];
      d.rankFailures = { gone: 2, a: 1 };
      d.origin.gone = { by: 'openclaw', key: 'k', source: 's', createdAt: 't' };
    });
    assert.equal(store.pruneFarSide(new Set(['a'])), 1);
    const d = store.readFarSide();
    assert.deepEqual(Object.keys(d.places), ['a']);
    assert.deepEqual(d.head, ['a']);
    assert.deepEqual(d.rankFailures, { a: 1 });
    assert.ok(d.origin.gone);
    rmSync(file());
    assert.equal(store.pruneFarSide(new Set(['a'])), 0);
    assert.equal(existsSync(file()), false, 'nothing to prune, nothing written');
  });
});
