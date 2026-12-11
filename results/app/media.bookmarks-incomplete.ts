import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { connectX, importStatus, saved, syncs, xAccount, xCalls } from '../worlds/x';

// His first import of 60 bookmarks: the pilot reads 5, then pages of 25. X answers the second of those pages badly:
// incompletely (a post it could not return named in `errors` beside the rest), or with an error. Nothing from that
// page is saved, the import waits for him, and when he resumes it goes on from that page, not from the start, and
// ends with all 60.

/** The pagination token of each bookmark page the Journal asked X for, in order ('' for the first page). */
const pagesAsked = async (d: Doors) => (await xCalls(d)).filter((s) => /\/bookmarks\?/.test(s.args[0]))
  .map((s) => new URL(s.args[0]).searchParams.get('pagination_token') ?? '');

async function failsThenResumes(d: Doors, partial: boolean) {
  const x = xAccount(60);
  await connectX(d, x);
  await syncs(d);
  await d.post('/api/bookmarks/settings', { pilotReviewed: true });
  if ((await saved(d)).length !== 5) throw new SetupFailed('setup failed: the pilot did not save 5 posts');
  x.failNext = [{ path: '/bookmarks$', after: 1, times: 1, partial, status: 503 }];
  await syncs(d, true);
  const how = partial ? 'incompletely' : 'with an error';
  const stopped = await importStatus(d);
  const kept = new Set(await saved(d));
  const asked = await pagesAsked(d);
  const badToken = asked[asked.length - 1];
  expect(stopped.job?.status === 'paused', `When X answered a page ${how}, the import did not stop to wait for you (it is ${stopped.job?.status}).`);
  expect(x.bookmarks.slice(30, 55).every((id) => !kept.has(id)), `Posts from the page X answered ${how} were saved anyway.`);
  expect(x.bookmarks.slice(0, 30).every((id) => kept.has(id)), `Posts imported before the page X answered ${how} were lost.`);
  await syncs(d, true);
  const end = await saved(d);
  const resumedFrom = (await pagesAsked(d))[asked.length];
  expect(end.length === 60 && x.bookmarks.every((id) => end.includes(id)), `After you resumed, your Journal has ${end.length} of your 60 bookmarks.`);
  expect(!!badToken && resumedFrom === badToken, 'When you resumed, the import started over instead of going on from the page X answered badly.');
}

export default {
  result: 'media.bookmarks-incomplete',
  ways: {
    'X leaves a post out of a page': (d) => failsThenResumes(d, true),
    'X fails on a page': (d) => failsThenResumes(d, false),
  },
} satisfies AppCheck;
