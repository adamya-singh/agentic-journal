import { expect, SetupFailed, type AppCheck, type Doors } from '../kit/checks';
import { connectX, firstImport, importStatus, paidCalls, syncs, xAccount } from '../worlds/x';

// The Journal's own side of his X budget: it calls X's paid API only when he asks (a sync, a resume, a folder read),
// a failed call is not tried again on its own, and an import that stopped waits for him, however many days pass. (The
// three-day refresh is the agent's, checked with it; X's own spending cap lives in X's console, out of the Journal's
// reach.)

/** `days` days pass, with the Journal's five-minute passes (and the bookmark worker's) through each of them. */
async function daysGoBy(d: Doors, days: number) {
  for (let i = 0; i < days; i++) {
    await d.daysPass(1);
    await d.fiveMinutesPass();
    await d.fiveMinutesPass();
  }
}

async function failsAndWaits(d: Doors, status: number) {
  const x = xAccount(40);
  await connectX(d, x);
  await syncs(d);
  await d.post('/api/bookmarks/settings', { pilotReviewed: true });
  x.failNext = [{ path: '/bookmarks$', times: 1, status }];
  await syncs(d, true);
  const before = (await paidCalls(d)).length;
  await daysGoBy(d, 4);
  const after = await paidCalls(d);
  expect(after.length === before, `After X answered ${status}, the Journal called X's paid API ${after.length - before} more times without you asking.`);
  expect((await importStatus(d)).job?.status === 'paused', 'An import that stopped on an error did not wait for you: it went on by itself.');
}

export default {
  result: 'media.x-budget',
  ways: {
    async 'nothing is asked for four days after an import'(d) {
      await connectX(d, xAccount(12));
      await firstImport(d);
      const before = (await paidCalls(d)).length;
      if (!before) throw new SetupFailed('setup failed: the import never called X');
      await daysGoBy(d, 4);
      const after = (await paidCalls(d)).length;
      expect(after === before, `In four days you asked for nothing, and the Journal called X's paid API ${after - before} times.`);
    },
    'X refuses a page for credits': (d) => failsAndWaits(d, 402),
    'X rate-limits a page': (d) => failsAndWaits(d, 429),
    'X fails on a page': (d) => failsAndWaits(d, 503),
  },
} satisfies AppCheck;
