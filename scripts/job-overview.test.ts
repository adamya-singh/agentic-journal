import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  automation,
  duration,
  elapsed,
  makeSnapshot,
  overview,
  summarize,
  easternInput,
  easternIso,
  groupOpportunities,
  observedPatterns,
  canonical,
} from '../src/lib/job-overview';
import {
  applyEmployerUpdate,
  deriveEmployerStage,
  normalizeEmployerUpdates,
} from '../src/app/api/jobs/email-update-utils';
import type {
  JobApplicationRecord,
  JobListing,
  JobEmployerUpdate,
  JobApplicationsStoreData,
} from '../src/lib/types';

const listing: JobListing = {
  id: 'a',
  company: 'Acme',
  positionTitle: 'AI Engineer',
  companySummary: '',
  location: 'NY',
  applicationCategories: ['new-grad'],
  track: 'focus',
  status: 'applied',
  salary: '',
  link: 'https://example.com/jobs/123/apply',
  source: { name: 'Board', link: '' },
  notes: '',
  savedAt: '2026-09-01T00:00:00Z',
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  statusHistory: [],
};
const application = (): JobApplicationRecord => ({
  listingId: 'a',
  status: 'submitted',
  resumeVariant: 'swe',
  attemptCount: 1,
  statusHistory: [],
  questions: [],
  createdAt: listing.createdAt,
  updatedAt: listing.createdAt,
  submittedAt: '2026-09-01T12:00:40Z',
  submissionAttemptedAt: '2026-09-01T12:00:00Z',
});
const event = (
  stage: JobEmployerUpdate['stage'],
  at: string,
  id = String(stage),
): JobEmployerUpdate => ({
  id,
  stage,
  receivedAt: at,
  appliedAt: '2026-09-22T00:00:00Z',
  source: 'email',
});
function view(a = application(), now = Date.parse('2026-09-22T12:00:00Z')) {
  const store = {
    applications: { a },
    emailUpdates: { enabled: true, pending: [], processed: {} },
  } as unknown as JobApplicationsStoreData;
  return overview([listing], store, { milestones: {}, groups: [] }, now);
}
test('duplicate matching preserves job query IDs and normalizes requisitions', () => {
  assert.notEqual(
    canonical('https://example.com/jobs?jobId=123'),
    canonical('https://example.com/jobs?jobId=456'),
  );
  assert.equal(
    canonical('https://example.com/jobs/Engineer_JR12345'),
    canonical('https://example.com/jobs/Developer_JR12345'),
  );
  assert.equal(
    canonical('https://example.com/jobs/123/apply?utm_source=mail'),
    canonical('https://example.com/jobs/123'),
  );
});
test('timing thresholds preserve signed durations and tolerate ingestion delay', () => {
  assert.equal(duration('2026-09-01T08:00:00-04:00', '2026-09-01T12:00:40Z'), 40000);
  assert.equal(automation(-120000), 'likely automated');
  assert.equal(automation(-120001), 'unknown');
  assert.equal(automation(300000), 'likely automated');
  assert.equal(automation(300001), 'rapid response');
  assert.equal(automation(3600001), 'unknown');
  assert.equal(elapsed(-30000), 'Around submission');
  assert.equal(duration('bad', 'bad'), null);
});

test('Eastern milestone entry handles DST and round trips', () => {
  assert.equal(easternIso('2026-09-22T09:30'), '2026-09-22T13:30:00.000Z');
  assert.equal(easternInput('2026-12-22T14:30:00Z'), '2026-12-22T09:30');
  assert.throws(() => easternIso('2026-03-08T02:30'));
});
test('snapshot answers and evidence stay detached from later changes', () => {
  const a = application();
  a.questions = [
    {
      id: 'q',
      prompt: 'Technical skills',
      kind: 'multi-select',
      required: true,
      resolution: 'answered',
      discoveredAt: a.createdAt,
      answer: ['TypeScript'],
    },
  ];
  a.submissionEvidence = { message: 'Received' };
  const snapshot = makeSnapshot(a, listing, false);
  (a.questions[0].answer as string[]).push('Python');
  a.submissionEvidence.message = 'changed';
  assert.deepEqual(snapshot.answers[0].answer, ['TypeScript']);
  assert.equal(snapshot.evidence?.message, 'Received');
});
test('confirmed duplicate groups deduplicate outcomes and recompute timing', () => {
  const r = view().rows[0];
  const other = { ...r, id: 'b', events: [event('assessment', '2026-09-01T12:01:00Z')] };
  const grouped = groupOpportunities([r, other], [{ id: 'g', listingIds: ['a', 'b'] }]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].assessmentMs, 60000);
  assert.equal(grouped[0].automation, 'likely automated');
  assert.deepEqual(groupOpportunities([r], []), [r]);
  assert.equal(observedPatterns(summarize(view().rows)).length, 0);
});
test('first outcomes survive rejection and repeated assessment invitations', () => {
  const a = application();
  a.employerUpdates = [
    event('rejected', '2026-09-03T12:00:00Z'),
    event('assessment', '2026-09-01T12:03:00Z', 'first'),
    event('assessment', '2026-09-02T12:00:00Z', 'repeat'),
  ];
  const data = view(a),
    stats = summarize(data.rows, 14, Date.parse('2026-09-22T12:00:00Z'));
  assert.equal(stats.counts.assessment, 1);
  assert.equal(stats.counts.rejected, 1);
  assert.equal(data.rows[0].first.assessment?.id, 'first');
  assert.equal(data.rows[0].assessmentMs, 180000);
  assert.equal(stats.times['assessment-next'].n, 1);
});
test('mature cohorts exclude recent applications and use event time not ingestion', () => {
  const a = application();
  a.employerUpdates = [event('rejected', '2026-09-02T12:00:00Z')];
  assert.equal(summarize(view(a).rows, 14, Date.parse('2026-09-05T12:00:00Z')).eligible, 0);
  const stats = summarize(view(a).rows, 14, Date.parse('2026-09-22T12:00:00Z'));
  assert.equal(stats.comparisons[0].outcomes.rejected, 1);
  a.employerUpdates = [event('rejected', '2026-09-20T12:00:00Z')];
  assert.equal(
    summarize(view(a).rows, 14, Date.parse('2026-09-22T12:00:00Z')).comparisons[0].outcomes
      .rejected,
    0,
  );
});
test('manual confirmation time is never treated as actual submission', () => {
  const a = application();
  a.submissionEvidence = { message: 'Submission confirmed manually in Agentic Journal' };
  a.submissionSnapshot = makeSnapshot(a, listing, false, true);
  assert.equal(a.submissionSnapshot.baseline, undefined);
  assert.equal(view(a).rows[0].baseline, undefined);
  assert.equal(makeSnapshot(a, listing, true, true).resumeHash, undefined);
});
test('pre-submission closure is distinct from employer rejection', () => {
  const a = application();
  delete a.submittedAt;
  delete a.submissionAttemptedAt;
  a.status = 'closed';
  const l = { ...listing, status: 'archived' as const };
  const store = {
    applications: { a },
    emailUpdates: { enabled: true, pending: [], processed: {} },
  } as unknown as JobApplicationsStoreData;
  const stats = summarize(overview([l], store, { milestones: {}, groups: [] }).rows);
  assert.equal(stats.closed, 1);
  assert.equal(stats.counts.rejected, 0);
  assert.equal(stats.submitted, 0);
});
test('an application set aside after it went out leaves the counts until the employer writes back', () => {
  const a = application();
  a.employerUpdates = [];
  delete a.employerStage;
  const l = { ...listing, status: 'archived' as const };
  const store = (record: typeof a) => ({
    applications: { a: record },
    emailUpdates: { enabled: true, pending: [], processed: {} },
  }) as unknown as JobApplicationsStoreData;
  assert.equal(summarize(overview([l], store(a), { milestones: {}, groups: [] }).rows).submitted, 0);
  const heard = { ...a, employerUpdates: [{ stage: 'interview', receivedAt: '2026-11-20T12:00:00.000Z' }] } as typeof a;
  assert.equal(summarize(overview([l], store(heard), { milestones: {}, groups: [] }).rows).submitted, 1);
});

test('informational events do not reset employer stages or move Simplify', () => {
  const a = application();
  a.employerStage = 'assessment';
  a.employerUpdates = [event('assessment', '2026-09-02T00:00:00Z')];
  a.simplifySync = {
    status: 'synced',
    targetStatus: 'Screen',
    attemptCount: 1,
    updatedAt: '2026-09-02T00:00:00Z',
  };
  const old = structuredClone(a.simplifySync);
  applyEmployerUpdate(
    a,
    {
      source: 'email',
      stage: null,
      eventKind: 'still-reviewing',
      receivedAt: '2026-09-03T00:00:00Z',
    },
    '2026-09-22T00:00:00Z',
  );
  assert.equal(a.employerStage, 'assessment');
  assert.deepEqual(a.simplifySync, old);
  assert.equal(
    deriveEmployerStage([{ ...event(null, '2026-09-03T00:00:00Z'), eventKind: 'still-reviewing' }]),
    undefined,
  );
});
test('mixed-offset events sort by actual time and details survive normalization', () => {
  const updates = [
    event('assessment', '2026-09-01T10:00:00-04:00'),
    {
      ...event('rejected', '2026-09-01T13:00:00Z'),
      outcomeReason: 'Position cancelled',
      enrichedAt: '2026-09-22T00:00:00Z',
    },
  ];
  assert.equal(deriveEmployerStage(updates), 'assessment');
  assert.equal(normalizeEmployerUpdates(updates)[1].outcomeReason, 'Position cancelled');
});
test('correction history retains only active milestones for analysis', () => {
  const a = application();
  const store = {
    applications: { a },
    emailUpdates: { enabled: true, pending: [], processed: {} },
  } as unknown as JobApplicationsStoreData;
  const base = {
    source: 'manual' as const,
    occurredAt: '2026-09-02T12:00:00Z',
    createdAt: '2026-09-02T12:00:00Z',
    note: '',
  };
  const row = overview([listing], store, {
    groups: [],
    milestones: {
      a: [
        { ...base, id: 'm1', kind: 'assessment-completed' },
        { ...base, id: 'm2', kind: 'assessment-passed', supersedes: 'm1' },
      ],
    },
  }).rows[0];
  assert.equal(row.milestones.length, 1);
  assert.equal(row.milestoneHistory.length, 2);
  assert.equal(row.first.interview, undefined);
});
test('new metadata persists, enrichment is idempotent and read endpoints do not write', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'overview-test-'));
  process.env.JOB_APPLICATION_JOBS_DIR = root;
  try {
    const { NextRequest } = await import('next/server');
    const store = await import('../src/app/api/jobs/application-store-utils');
    const emails = await import('../src/app/api/jobs/applications/email-updates/route');
    const a = application();
    a.employerUpdates = [{ ...event('rejected', '2026-09-02T12:00:00Z'), gmailMessageId: 'msg' }];
    a.submissionSnapshot = makeSnapshot(a, listing, true);
    a.simplifySync = {
      status: 'synced',
      targetStatus: 'Rejected',
      attemptCount: 1,
      updatedAt: '2026-09-03T00:00:00Z',
    };
    writeFileSync(
      path.join(root, 'listings.json'),
      JSON.stringify({ schemaVersion: 2, listings: [listing] }),
    );
    store.writeJobApplicationsStore({
      ...store.getEmptyJobApplicationsStore(),
      applications: { a },
    });
    assert.deepEqual(
      store.readJobApplicationsStore().applications.a.submissionSnapshot,
      JSON.parse(JSON.stringify(a.submissionSnapshot)),
    );
    for (let i = 0; i < 2; i++) {
      const r = await emails.POST(
        new NextRequest('http://localhost/api/jobs/applications/email-updates', {
          method: 'POST',
          body: JSON.stringify({
            action: 'enrich',
            emails: [{ gmailMessageId: 'msg', outcomeReason: 'Position cancelled' }],
          }),
        }),
      );
      assert.equal(r.status, 200);
    }
    const saved = store.readJobApplicationsStore();
    assert.equal(saved.applications.a.employerUpdates?.length, 1);
    assert.deepEqual(saved.applications.a.simplifySync, a.simplifySync);
    assert.equal(saved.emailUpdates.lastPolledAt, undefined);
    const overviewRoute = await import('../src/app/api/jobs/overview/route');
    const before = readFileSync(path.join(root, 'applications.json'), 'utf8');
    assert.equal(
      (await overviewRoute.GET(new NextRequest('http://localhost/api/jobs/overview'))).status,
      200,
    );
    assert.equal(readFileSync(path.join(root, 'applications.json'), 'utf8'), before);
    const { validateInsights, generateAnalysis, safeQualifications } =
      await import('../src/app/api/jobs/overview/analysis/service');
    assert.throws(() =>
      validateInsights(
        [
          {
            kind: 'hypothesis',
            text: 'Maybe role fit',
            limitations: 'Small sample',
            applicationIds: ['missing'],
            eventIds: [],
          },
        ],
        view(),
      ),
    );
    assert.throws(() =>
      validateInsights(
        [
          {
            kind: 'hypothesis',
            text: '50% rejected',
            limitations: 'Small sample',
            applicationIds: ['a'],
            eventIds: [],
          },
        ],
        view(),
      ),
    );
    const redacted = safeQualifications({
      ...view().rows[0],
      answers: [
        { prompt: 'Gender', answer: 'private', provenance: 'answered' },
        { prompt: 'Project Password', answer: 'secret', provenance: 'answered' },
        {
          prompt: 'Technical skills',
          answer: 'TypeScript https://private.example/token person@example.com',
          provenance: 'generated',
        },
      ],
    });
    assert.equal(redacted.length, 1);
    assert.ok(!JSON.stringify(redacted).includes('private.example'));
    assert.ok(!JSON.stringify(redacted).includes('person@example'));
    const previous = { fingerprint: 'old', generatedAt: '2026-09-01', insights: [] };
    writeFileSync(path.join(root, 'overview-analysis.json'), JSON.stringify(previous));
    const failing = (async () => {
      throw new Error('model unavailable');
    }) as never;
    await assert.rejects(generateAnalysis(true, failing));
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(root, 'overview-analysis.json'), 'utf8')),
      previous,
    );
    const mock = (async () => ({
      object: {
        insights: [
          {
            kind: 'hypothesis',
            text: 'Role specialization may matter; compare similar roles to test this.',
            limitations: 'Sparse observations and selection differences.',
            applicationIds: ['a'],
            eventIds: [],
          },
        ],
      },
    })) as never;
    const generated = await generateAnalysis(true, mock);
    assert.equal(generated.insights.length, 1);
    assert.equal((await generateAnalysis(false, failing)).generatedAt, generated.generatedAt);
    const milestoneRequest = (supersedes?: string) =>
      new NextRequest('http://localhost/api/jobs/overview', {
        method: 'POST',
        body: JSON.stringify({
          action: 'milestone',
          listingId: 'a',
          kind: supersedes ? 'assessment-passed' : 'assessment-completed',
          occurredAt: '2026-09-03T12:00:00Z',
          note: '',
          ...(supersedes ? { supersedes } : {}),
        }),
      });
    assert.equal((await overviewRoute.POST(milestoneRequest())).status, 200);
    const firstMilestone = JSON.parse(
      readFileSync(path.join(root, 'overview-metadata.json'), 'utf8'),
    ).milestones.a[0].id;
    assert.equal((await overviewRoute.POST(milestoneRequest(firstMilestone))).status, 200);
    assert.equal((await overviewRoute.POST(milestoneRequest(firstMilestone))).status, 400);
    const { withOverviewLock } = await import('../src/app/api/jobs/overview/store');
    let release!: () => void;
    const pending = withOverviewLock(
      'test',
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    await assert.rejects(withOverviewLock('test', async () => {}));
    release();
    await pending;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('resume match never reaches the AI report: the analysis fingerprint is the same with and without it', async () => {
  const { evidenceBundle, fingerprint } = await import('../src/app/api/jobs/overview/analysis/service');
  const matched = application();
  matched.resumeMatch = { score: 87, label: 'Strong Resume Match', matchedKeywords: ['PyTorch'], recordedAt: '2026-09-01T12:00:00Z', attemptCount: 1 };
  const withMatch = view(matched);
  assert.equal(withMatch.rows[0].resumeMatch?.score, 87);
  assert.equal(fingerprint(withMatch), fingerprint(view()));
  assert.ok(!JSON.stringify(evidenceBundle(withMatch)).includes('Strong Resume Match'));
});
test('the AI report gets neither an email’s notes nor a link, an address or a password from its other words', async () => {
  const { evidenceBundle } = await import('../src/app/api/jobs/overview/analysis/service');
  const told = application();
  told.employerUpdates = [{ id: 'e-told', source: 'email', stage: 'interview', receivedAt: '2026-09-04T12:00:00Z', appliedAt: '2026-09-04T12:00:00Z',
    notes: 'With Edda Marsh, passcode Qx7: https://teams.example/join', supportingParaphrase: 'Edda (edda@lakeview.example) shared https://pad.example/A?key=1. The password is hunter2.', outcomeReason: 'See https://jobs.example/why' }];
  const [event] = evidenceBundle(view(told)).rows[0].events;
  assert.deepEqual([event.reason, event.paraphrase], ['See [redacted]', 'Edda [redacted] shared [redacted] The password [redacted].']);
  assert.ok(!/Marsh|Qx7|https:|hunter2|notes/.test(JSON.stringify(event)));
});
test('the overview cron is declared at 9 AM New York time only when OpenClaw has none, and startup skips it when disabled', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'overview-cron-test-'));
  const log = path.join(root, 'calls.log');
  const jobs = path.join(root, 'jobs.json');
  const stub = path.join(root, 'openclaw-stub.js');
  writeFileSync(stub, `
    const fs = require('fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
    if (args[1] === 'list') process.stdout.write(JSON.stringify({ jobs: JSON.parse(fs.readFileSync(${JSON.stringify(jobs)}, 'utf8')) }));
    else process.stdout.write('{"ok":true}');
  `);
  const previous = process.env.OPENCLAW_CLI_PATH;
  process.env.OPENCLAW_CLI_PATH = stub;
  try {
    const { ensureOverviewCron } = await import('../src/app/api/jobs/overview/scheduler');
    const calls = () => readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as string[]);
    writeFileSync(jobs, JSON.stringify([{ id: 'old', name: 'Agentic Journal Job Overview Analysis', enabled: false }]));
    await ensureOverviewCron();
    assert.deepEqual(calls(), [['cron', 'list', '--all', '--json']]);
    writeFileSync(jobs, '[]');
    await ensureOverviewCron();
    const add = calls()[2];
    const flag = (name: string) => add[add.indexOf(name) + 1];
    assert.deepEqual(add.slice(0, 2), ['cron', 'add']);
    assert.equal(flag('--cron'), '0 9 * * *');
    assert.equal(flag('--tz'), 'America/New_York');
    assert.equal(calls().length, 3);
  } finally {
    if (previous === undefined) delete process.env.OPENCLAW_CLI_PATH;
    else process.env.OPENCLAW_CLI_PATH = previous;
    rmSync(root, { recursive: true, force: true });
  }
  // JOB_OVERVIEW_SCHEDULER_DISABLED=1 is read by the startup hook, which then never calls ensureOverviewCron.
  const startup = readFileSync(new URL('../src/instrumentation.ts', import.meta.url), 'utf8');
  assert.equal(startup.match(/ensureOverviewCron\(\)/g)?.length, 1);
  assert.match(
    startup,
    /if \(process\.env\.JOB_OVERVIEW_SCHEDULER_DISABLED !== '1'\) \{\s*const \{ ensureOverviewCron \} = await import\('\.\/app\/api\/jobs\/overview\/scheduler'\);\s*ensureOverviewCron\(\)/,
  );
});
