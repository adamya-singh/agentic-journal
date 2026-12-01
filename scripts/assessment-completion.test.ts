import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '../src/lib/types';
import type { Milestone } from '../src/lib/job-overview';

const root = mkdtempSync(path.join(tmpdir(), 'oa-completion-'));
process.env.BACKEND_DATA_DIR = root;
delete process.env.JOB_APPLICATION_JOBS_DIR;
after(() => rmSync(root, { recursive: true, force: true }));

const today = new Intl.DateTimeFormat('en-CA').format(new Date());
const invite = (id: string): JobEmployerUpdate => ({
  id, source: 'email', stage: 'assessment', receivedAt: '2026-11-01T12:00:00Z', appliedAt: '2026-11-01T13:00:00Z',
} as JobEmployerUpdate);
const record = (listingId: string): JobApplicationRecord => ({
  listingId, status: 'submitted', resumeVariant: 'swe', attemptCount: 1, statusHistory: [], questions: [],
  createdAt: '2026-10-30T00:00:00Z', updatedAt: '2026-10-30T00:00:00Z', submittedAt: '2026-10-30T12:00:00Z',
  employerStage: 'assessment', employerUpdates: [invite(`invite-${listingId}`)],
});
const listing = (id: string) => ({ id, company: id, positionTitle: 'SWE', link: 'https://example.com/job' }) as JobListing;
const milestones = (): Record<string, Milestone[]> =>
  JSON.parse(readFileSync(path.join(root, 'jobs', 'overview-metadata.json'), 'utf8')).milestones;

test('completing an OA task records the assessment on its application, and undoing takes it back', async () => {
  const store = await import('../src/app/api/jobs/application-store-utils');
  const { ensureAssessmentTask } = await import('../src/app/api/jobs/assessment-task-utils');
  const { completeTaskForDate, uncompleteTaskForDate } = await import('../src/app/api/tasks/today/completion-utils');
  const { recordAssessmentCompletions } = await import('../src/app/api/jobs/assessment-completion-utils');
  const { saveJson } = await import('../src/app/api/jobs/overview/store');

  const auto = record('auto'), byHand = record('by-hand'), open = record('open');
  for (const application of [auto, byHand, open]) ensureAssessmentTask(application, listing(application.listingId), '2026-11-01T13:00:00Z');
  store.writeJobApplicationsStore({
    ...store.getEmptyJobApplicationsStore(),
    applications: { auto, 'by-hand': byHand, open },
  });
  // Already recorded by hand before the task is checked off: nothing is added on top.
  saveJson('overview-metadata.json', {
    groups: [],
    milestones: { 'by-hand': [{ id: 'm', kind: 'assessment-completed', source: 'manual', note: '', occurredAt: '2026-11-02T12:00:00Z', createdAt: '2026-11-02T12:00:00Z' }] },
  });

  const completedAt = '2026-11-03T01:00:00.000Z';
  for (const application of [auto, byHand])
    assert.equal(completeTaskForDate(today, 'have-to-do', application.assessmentTask!.taskId, { completedAt }).status, 'completed');

  assert.equal(milestones()['by-hand'].length, 1);
  assert.equal(milestones().open, undefined);
  const [recorded] = milestones().auto;
  assert.deepEqual(
    { kind: recorded.kind, occurredAt: recorded.occurredAt, source: recorded.source, taskId: recorded.taskId },
    { kind: 'assessment-completed', occurredAt: completedAt, source: 'task', taskId: auto.assessmentTask!.taskId },
  );

  // The sweep (CLI completions, older ones) finds nothing left to add and never doubles up.
  assert.equal(recordAssessmentCompletions(), 0);
  assert.equal(milestones().auto.length, 1);

  // A completion that never went through the app is picked up by the sweep.
  saveJson('overview-metadata.json', { groups: [], milestones: {} });
  assert.equal(recordAssessmentCompletions(), 2);
  assert.equal(recordAssessmentCompletions(), 0);

  assert.equal(uncompleteTaskForDate(today, 'have-to-do', auto.assessmentTask!.taskId).status, 'uncompleted');
  assert.equal(milestones().auto.length, 0);
  assert.equal(milestones()['by-hand'].length, 1);
});
