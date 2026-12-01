import assert from 'node:assert/strict';
import test from 'node:test';
import { holdApplicationForReview, isYcListing } from '../src/app/api/jobs/application-store-utils';

const draft = () => {
  const application = { listingId: 'a', status: 'in-progress', questions: [], statusHistory: [], updatedAt: '' } as any;
  const store = { applications: { a: application }, reviewItems: [{ listingId: 'a', status: 'pending' }], candidateFacts: {} } as any;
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

test('a Y Combinator posting is known by its link or its source', () => {
  assert.equal(isYcListing({ link: 'https://www.workatastartup.com/jobs/1' }), true);
  assert.equal(isYcListing({ link: 'https://www.ycombinator.com/companies/x/jobs/y' }), true);
  assert.equal(isYcListing({ link: 'https://jobs.ashbyhq.com/x', source: { name: 'Y Combinator' } }), true);
  assert.equal(isYcListing({ link: 'https://jobs.ashbyhq.com/notycombinator.com.evil/x', source: { name: 'Jobright' } }), false);
});
