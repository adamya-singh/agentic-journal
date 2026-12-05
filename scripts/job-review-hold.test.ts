import assert from 'node:assert/strict';
import test from 'node:test';
import { holdApplicationForReview, isYcListing } from '../src/app/api/jobs/application-store-utils';
import type { JobApplicationRecord, JobApplicationsStoreData } from '../src/lib/types';

const draft = () => {
  const application = { listingId: 'a', status: 'in-progress', questions: [], statusHistory: [], updatedAt: '' } as unknown as JobApplicationRecord;
  const store = { applications: { a: application }, reviewItems: [{ listingId: 'a', status: 'pending' }], candidateFacts: {} } as unknown as JobApplicationsStoreData;
  return { store, application };
};
const now = '2026-12-01T12:00:00.000Z';

test('a finished draft is held one day, or until a later time that was asked for', () => {
  const usual = draft();
  assert.equal(holdApplicationForReview(usual.store, usual.application, now), '2026-12-02T12:00:00.000Z');
  const held = draft();
  assert.equal(holdApplicationForReview(held.store, held.application, now, '2026-12-07T02:00:00.000Z'), '2026-12-07T02:00:00.000Z');
  assert.equal(held.application.status, 'awaiting-user-input');
  // A hold time that is nearly here or already past never shortens the one day.
  const past = draft();
  assert.equal(holdApplicationForReview(past.store, past.application, now, '2026-12-01T20:00:00.000Z'), '2026-12-02T12:00:00.000Z');
  const bad = draft();
  assert.equal(holdApplicationForReview(bad.store, bad.application, now, 'not a date'), '2026-12-02T12:00:00.000Z');
});

test('a paused Y Combinator draft is held with no time to send itself', () => {
  const fresh = draft();
  assert.equal(holdApplicationForReview(fresh.store, fresh.application, now, '2026-12-07T02:00:00.000Z', true), null);
  assert.equal(fresh.application.status, 'awaiting-user-input');
  assert.equal(fresh.application.reviewHoldSince, now);
  assert.equal(fresh.application.autoSubmitEligibleAt, undefined);
  // A send time stamped before the pause, even one already past, is taken away rather than sending it.
  const stamped = draft();
  stamped.application.autoSubmitEligibleAt = '2026-11-30T12:00:00.000Z';
  stamped.application.lease = { token: 't', claimedAt: now, expiresAt: '2026-12-01T12:30:00.000Z' };
  assert.equal(holdApplicationForReview(stamped.store, stamped.application, now, null, true), null);
  assert.deepEqual(
    { status: stamped.application.status, since: stamped.application.reviewHoldSince, at: stamped.application.autoSubmitEligibleAt, lease: stamped.application.lease },
    { status: 'awaiting-user-input', since: now, at: undefined, lease: undefined },
  );
  // Not paused, the same stamped-and-past draft goes on to send, as before.
  const unpaused = draft();
  unpaused.application.autoSubmitEligibleAt = '2026-11-30T12:00:00.000Z';
  assert.equal(holdApplicationForReview(unpaused.store, unpaused.application, now), null);
  assert.equal(unpaused.application.status, 'in-progress');
  assert.equal(unpaused.application.reviewHoldSince, undefined);
});

test('a Y Combinator posting is known by its link or its source', () => {
  assert.equal(isYcListing({ link: 'https://www.workatastartup.com/jobs/1' }), true);
  assert.equal(isYcListing({ link: 'https://www.ycombinator.com/companies/x/jobs/y' }), true);
  assert.equal(isYcListing({ link: 'https://jobs.ashbyhq.com/x', source: { name: 'Y Combinator' } }), true);
  assert.equal(isYcListing({ link: 'https://jobs.ashbyhq.com/notycombinator.com.evil/x', source: { name: 'Jobright' } }), false);
});
