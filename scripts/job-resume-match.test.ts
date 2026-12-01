import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { JobApplicationRecord } from '../src/lib/types';
import { describeResumeMatch, normalizeResumeMatch } from '../src/lib/job-resume-match';

// Simplify's resume match score: read by the worker off Simplify's popup, kept on the application.
const root = mkdtempSync(path.join(tmpdir(), 'agentic-journal-resume-match-'));
const jobsDir = path.join(root, 'jobs');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = path.join(root, 'resumes');
process.env.BACKEND_DATA_DIR = path.join(root, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(root, 'missing-openclaw-cli.mjs');

let store: typeof import('../src/app/api/jobs/application-store-utils');
let update: typeof import('../src/app/api/jobs/applications/update/route');
const now = '2026-12-01T12:00:00.000Z';
const lease = () => ({ token: 'lease', claimedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString() });
const application = (id: string, over: Partial<JobApplicationRecord> = {}): JobApplicationRecord => ({
  listingId: id, status: 'in-progress', resumeVariant: 'mle', attemptCount: 2,
  statusHistory: [], questions: [], createdAt: now, updatedAt: now, lease: lease(), ...over,
});
const post = (body: unknown) =>
  update.POST(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }));
const put = (record: JobApplicationRecord) =>
  store.mutateJobApplicationsStore((data) => {
    data.applications[record.listingId] = record;
  });
const get = (id: string) => store.readJobApplicationsStore().applications[id];

before(async () => {
  mkdirSync(jobsDir, { recursive: true });
  const listing = (id: string) => ({
    id, title: 'Research Engineer', company: 'Acme', url: `https://example.com/${id}`, status: 'saved',
    statusHistory: [], createdAt: now, updatedAt: now, savedAt: now,
  });
  writeFileSync(path.join(jobsDir, 'listings.json'), JSON.stringify({ listings: ['a', 'b'].map(listing) }));
  store = await import('../src/app/api/jobs/application-store-utils');
  update = await import('../src/app/api/jobs/applications/update/route');
});

test('a reading keeps what the popup showed and drops what makes no sense', () => {
  const full = normalizeResumeMatch(
    { score: 80, label: '  Strong Resume  Match ', keywordsMatched: 4, keywordsTotal: 5, missingKeywords: ['Synthetic data', 'synthetic data', ' '], resumeName: 'Adamya_Singh_resume' },
    { recordedAt: now, attemptCount: 2 },
  );
  assert.deepEqual(full, {
    score: 80, label: 'Strong Resume Match', keywordsMatched: 4, keywordsTotal: 5,
    missingKeywords: ['Synthetic data'], resumeName: 'Adamya_Singh_resume', recordedAt: now, attemptCount: 2,
  });
  assert.equal(describeResumeMatch(full!), '80 · Strong Resume Match · 4 of 5 keywords');
  // More matched than there are, or only half the pair: the counts go, the score stays.
  const odd = normalizeResumeMatch({ score: 61.6, keywordsMatched: 6, keywordsTotal: 5 }, { recordedAt: now });
  assert.deepEqual(odd, { score: 62, recordedAt: now, attemptCount: 0 });
  assert.equal(describeResumeMatch(odd!), '62');
  // Lists with no counts give the counts.
  const listed = normalizeResumeMatch({ score: 50, matchedKeywords: ['Python'], missingKeywords: ['Rust', 'Go'] }, { recordedAt: now });
  assert.deepEqual([listed?.keywordsMatched, listed?.keywordsTotal], [1, 3]);
  for (const bad of [null, {}, { score: '80' }, { score: 140 }, { score: -1 }, { score: 80 }]) {
    assert.equal(normalizeResumeMatch(bad), undefined);
  }
});

test('the worker records the score without moving the application, and a later reading replaces it', async () => {
  await put(application('a', { progress: { step: 'autofill', label: 'Autofilling', updatedAt: now } }));
  const first = await post({ listingId: 'a', leaseToken: 'lease', action: 'record-resume-match', score: 80, label: 'Strong Resume Match', keywordsMatched: 4, keywordsTotal: 5 });
  assert.equal(first.status, 200);
  const saved = get('a');
  assert.equal(saved.resumeMatch?.score, 80);
  assert.equal(saved.resumeMatch?.attemptCount, 2);
  assert.ok(saved.resumeMatch?.recordedAt);
  assert.deepEqual([saved.status, saved.statusHistory.length, saved.lease?.token, saved.progress?.step], ['in-progress', 0, 'lease', 'autofill']);
  await post({ listingId: 'a', leaseToken: 'lease', action: 'record-resume-match', score: 55, label: 'Fair Resume Match' });
  assert.deepEqual([get('a').resumeMatch?.score, get('a').resumeMatch?.keywordsTotal], [55, undefined]);
});

test('a score that is not a score, or a run without the lease, records nothing', async () => {
  await put(application('b'));
  assert.equal((await post({ listingId: 'b', leaseToken: 'lease', action: 'record-resume-match', score: 140 })).status, 400);
  assert.equal((await post({ listingId: 'b', leaseToken: 'lease', action: 'record-resume-match' })).status, 400);
  assert.equal((await post({ listingId: 'b', leaseToken: 'other', action: 'record-resume-match', score: 80 })).status, 409);
  assert.equal(get('b').resumeMatch, undefined);
});

test('the score in force when the application is sent is kept with the submission', async () => {
  await put(application('b', {
    resumeMatch: { score: 80, label: 'Strong Resume Match', keywordsMatched: 4, keywordsTotal: 5, recordedAt: now, attemptCount: 2 },
  }));
  await store.mutateJobApplicationsStore((data) => store.captureSubmissionSnapshot(data.applications.b));
  assert.equal(get('b').submissionSnapshot?.resumeMatch?.score, 80);
  // A reading taken after sending does not rewrite what was sent.
  await store.mutateJobApplicationsStore((data) => {
    data.applications.b.resumeMatch!.score = 40;
    store.captureSubmissionSnapshot(data.applications.b);
  });
  assert.deepEqual([get('b').resumeMatch?.score, get('b').submissionSnapshot?.resumeMatch?.score], [40, 80]);
});
