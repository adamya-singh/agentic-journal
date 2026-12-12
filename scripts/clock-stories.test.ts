import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { activeStories, addStories, clockStoriesView, readStories, retireStory, setStories, validateStories } from '../src/lib/clock-stories/store.ts';
import { storySlot } from '../src/lib/clock-stories/types.ts';

let dir: string, previous: string | undefined;
beforeEach(() => {
  previous = process.env.BACKEND_DATA_DIR;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clock-stories-test-'));
  process.env.BACKEND_DATA_DIR = dir;
});
afterEach(() => {
  if (previous === undefined) delete process.env.BACKEND_DATA_DIR;
  else process.env.BACKEND_DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

// The first bytes of a JPEG are all the store reads to know one; the name says nothing.
const picture = (name: string, bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
};
const story = (id: string, extra: Record<string, unknown> = {}) => ({
  id, kind: 'story', label: 'TOP STORY', headline: 'One rotation lets separate models read each other', source: { name: '@viviencheng__' }, ...extra,
});
const rundown = (id: string, items: unknown[]) => ({ id, kind: 'rundown', label: 'THE RUNDOWN', items, source: { name: 'Your X bookmarks' } });
const images = () => fs.readdirSync(path.join(dir, 'clock-stories', 'images'));

test('set replaces the stories on the clock, keeps its own copy of each picture, and the clock gets them in order', async () => {
  await setStories([story('first')]);
  const { retired, added } = await setStories([
    story('top', { image: picture('shot.png'), imageAlt: 'A diagram' }),
    { id: 'qwen', kind: 'number', label: 'BY THE NUMBERS', figure: { from: '44%', to: '84%' }, headline: 'Qwen3-32B on its own labels', source: { name: '@runlatentai' } },
  ]);
  assert.deepEqual(retired, ['first']);
  assert.deepEqual(added.map((s) => s.id), ['top', 'qwen']);
  // Sniffed as a JPEG, whatever the file was called.
  assert.match(added[0].image!, /^[0-9a-f]{12}\.jpg$/);
  assert.deepEqual(images(), [added[0].image]);
  const view = clockStoriesView();
  assert.equal(view.paceSeconds, 300);
  assert.deepEqual(view.stories.map((s) => s.id), ['top', 'qwen']);
  assert.equal(view.stories[0].imageUrl, `/api/clock/images/${added[0].image}`);
  assert.equal(Date.parse(added[0].expiresAt) - Date.parse(added[0].createdAt), 36 * 3600_000);
});

test('one invalid story writes nothing, and the error names the field', async () => {
  await setStories([story('keep')]);
  const long = 'x'.repeat(82);
  await assert.rejects(
    setStories([story('fine'), rundown('rows', [{ headline: 'Short one' }, { headline: long }])]),
    /Nothing was written: 1 of 2 stories are invalid\. rows: items\.1\.headline: too long \(82 > 70\)/,
  );
  assert.deepEqual(activeStories().map((s) => s.id), ['keep']);
  const checks = (await validateStories([story('okay'), story('bad', { headline: undefined })])).stories;
  assert.deepEqual(checks.map((c) => c.ok), [true, false]);
  assert.match(checks[1].error!, /headline: required for a story/);
});

test('each kind keeps its own shape, and only plain text is taken', async () => {
  const errorOf = async (value: unknown) => (await validateStories([value])).stories[0].error ?? '';
  assert.match(await errorOf({ ...rundown('rrr', [{ headline: 'a' }, { headline: 'b' }]), headline: 'Not here' }), /headline: a rundown has no headline/);
  assert.match(await errorOf(rundown('rrr', [{ headline: 'only one' }])), /items: a rundown needs 2 to 4 items \(it has 1\)/);
  assert.match(await errorOf({ ...story('nnn'), kind: 'number' }), /figure: required for a number/);
  assert.match(await errorOf(story('sss', { figure: { to: '84%' } })), /figure: only a number/);
  assert.match(await errorOf(story('sss', { image: picture('a.jpg') })), /imageAlt: required when image is set/);
  assert.match(await errorOf(story('sss', { headline: 'Bold <b>claim</b>' })), /headline: has markup/);
  assert.match(await errorOf(story('sss', { dek: 'line\u0007bell' })), /dek: has a control or invisible character/);
  assert.match(await errorOf(story('Bad Id')), /id: use 3 to 60 lowercase/);
  assert.match(await errorOf(story('sss', { extra: 1 })), /Unrecognized key/);
  assert.match(await errorOf(story('sss', { source: { name: '@x', url: 'http://example.com' } })), /source\.url: must be an https/);
});

test('a picture must really be one, and is fetched only over https from a public host', async () => {
  const errorOf = async (image: string) => (await validateStories([story('sss', { image, imageAlt: 'x' })])).stories[0].error ?? '';
  assert.match(await errorOf(picture('fake.png', Buffer.from('not a picture'))), /image: the picture could not be used: .* is not a PNG, JPEG, WebP or GIF/);
  assert.match(await errorOf(path.join(dir, 'missing.jpg')), /no file at/);
  assert.match(await errorOf('http://example.com/a.jpg'), /only https:\/\/ addresses/);
  assert.match(await errorOf('https://127.0.0.1/a.jpg'), /private or local address/);
  assert.match(await errorOf('https://[::1]/a.jpg'), /private or local address/);
  assert.match(await errorOf('https://10.1.2.3/a.jpg'), /private or local address/);
  // validate checks pictures but stores none.
  await validateStories([story('sss', { image: picture('ok.jpg'), imageAlt: 'x' })]);
  assert.equal(fs.existsSync(path.join(dir, 'clock-stories', 'images')), false);
});

test('add puts stories after the ones on the clock, retire takes one off, and an id on the clock is not reused', async () => {
  await setStories([story('one')]);
  await addStories([story('two')]);
  await assert.rejects(addStories([story('two')]), /two: id: two is already on the clock/);
  assert.deepEqual(clockStoriesView().stories.map((s) => s.id), ['one', 'two']);
  retireStory('one');
  assert.deepEqual(clockStoriesView().stories.map((s) => s.id), ['two']);
  assert.throws(() => retireStory('one'), /No story with id one is on the clock/);
});

test('expired stories leave the clock, and set prunes stories and pictures off it for more than 7 days', async () => {
  const t0 = new Date('2026-12-01T10:00:00Z');
  await setStories([story('old', { image: picture('old.jpg'), imageAlt: 'x' })], t0);
  assert.equal(clockStoriesView(new Date('2026-12-02T23:00:00Z')).stories.length, 0);
  await setStories([story('mid')], new Date('2026-12-05T10:00:00Z'));
  assert.equal(images().length, 1, 'a story off the clock for 2 days keeps its picture');
  await setStories([story('new')], new Date('2026-12-12T10:00:00Z'));
  assert.deepEqual(readStories().map((s) => s.id), ['mid', 'new']);
  assert.deepEqual(images(), []);
});

test('the story on the clock follows the wall clock, five minutes each', () => {
  const pace = 300_000;
  assert.deepEqual(storySlot(10 * pace + 60_000, 3), { index: 1, progress: 0.2, secondsLeft: 240 });
  assert.equal(storySlot(12 * pace, 3).index, 0);
});

test('the clock-stories cron is added once, at 5:30, and skipped when disabled or already there', async () => {
  const { ensureClockStoriesCron, CLOCK_STORIES_CRON_NAME } = await import('../src/lib/clock-stories/cron.ts');
  const calls: string[][] = [];
  const deps = (exists: boolean, available = true) => ({
    available: () => available,
    find: async () => (exists ? { id: 'j1', name: CLOCK_STORIES_CRON_NAME, enabled: true, running: false } : null),
    run: async (args: string[]) => { calls.push(args); return '{}'; },
  });
  assert.equal(await ensureClockStoriesCron(deps(false, false)), 'disabled');
  assert.equal(await ensureClockStoriesCron(deps(true)), 'exists');
  process.env.CLOCK_STORIES_CRON_DISABLED = '1';
  assert.equal(await ensureClockStoriesCron(deps(false)), 'disabled');
  delete process.env.CLOCK_STORIES_CRON_DISABLED;
  assert.equal(calls.length, 0);
  assert.equal(await ensureClockStoriesCron(deps(false)), 'added');
  const args = calls[0];
  const val = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(val('--name'), 'Agentic Journal Clock Stories');
  assert.equal(val('--declaration-key'), 'agentic-journal.clock-stories.v1');
  assert.equal(val('--cron'), '30 5 * * *');
  assert.equal(val('--tz'), 'America/New_York');
  assert.equal(val('--session'), 'isolated');
  assert.equal(val('--timeout-seconds'), '900');
  assert.ok(args.includes('--no-deliver'));
  assert.equal(val('--message'), "Run the agentic-journal-clock-stories skill: write today's stories for the phone clock.");
});
