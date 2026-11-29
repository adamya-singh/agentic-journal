import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { JobApplicationQuestion, JobApplicationRecord } from '../src/lib/types';

const testRoot = mkdtempSync(path.join(tmpdir(), 'agentic-journal-documents-'));
const jobsDir = path.join(testRoot, 'jobs');
process.env.JOB_APPLICATION_JOBS_DIR = jobsDir;
process.env.JOB_APPLICATION_RESUME_DIR = path.join(testRoot, 'resumes');
process.env.BACKEND_DATA_DIR = path.join(testRoot, 'backend');
process.env.OPENCLAW_CLI_PATH = path.join(testRoot, 'missing-openclaw-cli.mjs');

let store: typeof import('../src/app/api/jobs/application-store-utils');
let route: typeof import('../src/app/api/jobs/applications/documents/route');
let notify: typeof import('../src/app/api/jobs/applications/review-notify');
const now = '2026-11-18T15:00:00.000Z';
const file = (prompt: string, required = true): JobApplicationQuestion =>
  ({ id: prompt, prompt, kind: 'file', required, resolution: 'pending', discoveredAt: now });
const waiting = (listingId: string, questions: JobApplicationQuestion[], extra: Partial<JobApplicationRecord> = {}): JobApplicationRecord => ({
  listingId, status: 'awaiting-user-input', resumeVariant: 'swe', attemptCount: 1, statusHistory: [],
  awaitingInputSince: now, questions, createdAt: now, updatedAt: now, ...extra,
});
const upload = (name: string, bytes: string, kind = 'transcript') => {
  const body = new FormData();
  body.set('kind', kind);
  body.set('file', new File([bytes], name, { type: 'application/pdf' }));
  return route.POST(new NextRequest('http://localhost/api/jobs/applications/documents', { method: 'POST', body }));
};

before(async () => {
  mkdirSync(jobsDir, { recursive: true });
  writeFileSync(path.join(jobsDir, 'listings.json'), JSON.stringify({ schemaVersion: 2, listings: [] }));
  store = await import('../src/app/api/jobs/application-store-utils');
  route = await import('../src/app/api/jobs/applications/documents/route');
  notify = await import('../src/app/api/jobs/applications/review-notify');
});
after(() => rmSync(testRoot, { recursive: true, force: true }));

test('a transcript upload is recognised however the posting words it', () => {
  const kind = (prompt: string) => store.standingDocumentFor({ kind: 'file', prompt });
  for (const prompt of [
    'Undergraduate Transcript', 'Academic Transcripts', 'Transcript',
    'Please provide a recent transcript of your undergraduate studies.*',
    'Please attach a single PDF with transcripts from all undergraduate and graduate institutions',
  ]) assert.equal(kind(prompt), 'transcript', prompt);
  for (const prompt of [
    'Graduate Transcript', 'Please provide a recent transcript of your graduate studies (if applicable)',
    'Please upload any graduate transcript (MS, PhD)',
  ]) assert.equal(kind(prompt), 'graduate-transcript', prompt);
  assert.equal(kind('Cover Letter'), null);
  assert.equal(store.standingDocumentFor({ kind: 'text', prompt: 'Transcript' }), null);
});

test('without a saved transcript the question waits; an optional graduate transcript is skipped', () => {
  const undergraduate = file('Undergraduate Transcript');
  const optionalGraduate = file('Graduate Transcript', false);
  const requiredGraduate = file('Graduate Transcript');
  assert.equal(store.answerFromDocuments(undergraduate, {}, now), false);
  assert.equal(store.answerFromDocuments(optionalGraduate, {}, now), true);
  assert.equal(optionalGraduate.resolution, 'skipped');
  assert.equal(store.answerFromDocuments(requiredGraduate, {}, now), false);
  assert.equal(requiredGraduate.resolution, 'pending');
});

test('saving the transcript answers every application waiting on it and sends them back to the worker', async () => {
  await store.mutateJobApplicationsStore((data) => {
    data.applications.ready = waiting('ready', [file('Please provide a recent transcript of your undergraduate studies.*'), file('Graduate Transcript', false)]);
    data.applications.more = waiting('more', [file('Undergraduate Transcript'), file('Writing Sample A: PDF File')]);
  });
  assert.equal((await upload('notes.txt', 'hello')).status, 400);
  assert.equal((await upload('transcript.pdf', 'not a pdf')).status, 400);
  assert.equal((await upload('transcript.pdf', '%PDF-1.4 x', 'passport')).status, 400);

  const saved = await (await upload('Adamya Singh Transcript.pdf', '%PDF-1.4 transcript')).json();
  assert.equal(saved.success, true);
  assert.deepEqual(saved.released, ['ready']);
  assert.equal(saved.documents.transcript.fileName, 'Adamya-Singh-Transcript.pdf');

  const data = store.readJobApplicationsStore();
  const [undergraduate, graduate] = data.applications.ready.questions;
  assert.equal(undergraduate.answer, saved.documents.transcript.answer);
  assert.equal(undergraduate.resolution, 'answered');
  assert.equal(graduate.resolution, 'skipped');
  assert.equal(data.applications.ready.status, 'in-progress');
  assert.ok(data.applications.ready.resumeRequestedAt);
  // The writing sample still needs him, so this one stays, with its transcript already answered.
  assert.equal(data.applications.more.status, 'awaiting-user-input');
  assert.equal(data.applications.more.questions[0].resolution, 'answered');
  assert.ok(store.applicationFileExists(saved.documents.transcript.answer));
  assert.deepEqual((await (await route.GET()).json()).documents, saved.documents);

  // A transcript question the worker reports later never stops the application.
  const later = file('Academic Transcripts');
  assert.equal(store.answerFromMemory(later, data, now), true);
  assert.equal(later.answer, saved.documents.transcript.answer);
});

test('an optional cover letter is left out; a required one waits', () => {
  const optionalUpload = file('Cover Letter', false);
  const optionalText: JobApplicationQuestion = { ...file('Cover letter', false), kind: 'text' };
  const either = file('Portfolio or Cover Letter', false);
  const required = file('Cover Letter');
  const other = file('Photo', false);
  for (const question of [optionalUpload, optionalText, either]) {
    assert.equal(store.skipOptionalCoverLetter(question, now), true);
    assert.equal(question.resolution, 'skipped');
  }
  for (const question of [required, other]) {
    assert.equal(store.answerFromMemory(question, { answerBank: [], documents: {} }, now), false);
    assert.equal(question.resolution, 'pending');
  }
});

test('the daily message lists drafted applications and when each sends itself', () => {
  const listing = (id: string, company: string) => ({ id, company, positionTitle: 'Software Engineer', track: 'focus' } as never);
  const drafted = (id: string, sendsAt: string, questions: JobApplicationQuestion[] = []) =>
    waiting(id, questions, { reviewHoldSince: now, autoSubmitEligibleAt: sendsAt });
  const eligibility: JobApplicationQuestion = {
    id: 'visa', prompt: 'Will you require visa sponsorship?', kind: 'single-select', required: true,
    resolution: 'auto-resolved', answer: 'No', discoveredAt: now,
  };
  const held = notify.heldForReview({
    later: drafted('later', '2026-11-19T20:00:00.000Z'),
    sooner: drafted('sooner', '2026-11-19T14:00:00.000Z'),
    approve: drafted('approve', '2026-11-19T10:00:00.000Z', [eligibility]),
    questions: waiting('questions', [file('Cover Letter')]),
    sent: { ...drafted('sent', now), status: 'submitted' },
  }, [listing('later', 'Later Co'), listing('sooner', 'Sooner Co'), listing('approve', 'Approve Co'), listing('questions', 'Q'), listing('sent', 'S')]);
  assert.deepEqual(held.map((item) => item.company), ['Sooner Co', 'Later Co', 'Approve Co']);

  const message = notify.buildReviewMessage(held, 'https://journal.example', new Date('2026-11-19T14:30:00.000Z'));
  const lines = message.split('\n');
  assert.equal(lines[0], '3 job applications are drafted and ready to send');
  assert.match(lines[1], /^• Sooner Co, Software Engineer: sends on OpenClaw’s next run$/);
  assert.match(lines[2], /^• Later Co, Software Engineer: sends itself today /);
  assert.equal(lines[3], '• Approve Co, Software Engineer: waits for you to approve 1 eligibility answer');
  assert.equal(lines[4], 'Review: https://journal.example/jobs');
});

test('up to two messages a day: 09:00, then 17:00 only for applications the first did not name', () => {
  const at = (hour: number) => new Date(2026, 10, 19, hour, 5);
  const day = '2026-11-19';
  const decide = (now: Date, state = {}, held = ['a', 'b'], disabled = false) => notify.decideReviewNotify({ now, disabled, state, held });
  assert.equal(decide(at(8)), 'quiet');
  assert.equal(decide(at(23)), 'quiet');
  assert.equal(decide(at(9)), 'send');
  assert.equal(decide(at(9), {}, []), 'nothing');
  const afterFirst = { day, sent: 1, told: ['a', 'b'], tries: 1 };
  assert.equal(decide(at(15), afterFirst, ['a', 'b', 'c']), 'too-early');
  assert.equal(decide(at(17), afterFirst, ['a', 'b']), 'nothing');
  assert.equal(decide(at(17), afterFirst, ['a', 'b', 'c']), 'send');
  assert.equal(decide(at(20), { day, sent: 2, told: ['a', 'b', 'c'] }, ['d']), 'sent-today');
  // Yesterday's state does not count against today.
  assert.equal(decide(at(9), { day: '2026-11-18', sent: 2, told: ['a', 'b'] }), 'send');
  assert.equal(decide(at(9), { day, tries: 4 }), 'tries-used');
  assert.equal(decide(at(9), {}, ['a'], true), 'disabled');
});

test('a sent message is recorded, and a failed send is not', async () => {
  await store.mutateJobApplicationsStore((data) => {
    data.applications.held = waiting('held', [], { reviewHoldSince: now, autoSubmitEligibleAt: '2026-11-20T15:00:00.000Z' });
  });
  writeFileSync(path.join(jobsDir, 'listings.json'), JSON.stringify({ schemaVersion: 2, listings: [{
    id: 'held', company: 'Held Co', companySummary: 'x', positionTitle: 'Engineer', location: 'NYC', applicationCategories: ['new-grad'],
    status: 'saved', salary: 'not listed', link: 'https://held.example/1', source: { name: 'x', link: 'https://held.example' },
    notes: 'Pros: a. Cons: b.', savedAt: now, statusHistory: [], createdAt: now, updatedAt: now,
  }] }));
  const sent: string[][] = [];
  const deps = (fail: boolean) => ({
    available: () => true, target: async () => '42',
    send: async (args: string[]) => { if (fail) throw new Error('down'); sent.push(args); return 'sent'; },
  });
  const morning = new Date(2026, 10, 19, 9, 5);
  assert.equal((await notify.notifyApplicationsReadyForReview(morning, deps(true))).decision, 'failed');
  const result = await notify.notifyApplicationsReadyForReview(morning, deps(false));
  assert.equal(result.decision, 'sent');
  assert.match(result.message!, /^1 job application is drafted and ready to send\n• Held Co, Engineer: sends itself /);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][sent[0].indexOf('--target') + 1], '42');
  assert.equal((await notify.notifyApplicationsReadyForReview(new Date(2026, 10, 19, 15, 0), deps(false))).decision, 'too-early');
  // Evening: nothing new is held, so no second message; a new draft earns one.
  const evening = new Date(2026, 10, 19, 17, 5);
  assert.equal((await notify.notifyApplicationsReadyForReview(evening, deps(false))).decision, 'nothing');
  await store.mutateJobApplicationsStore((data) => {
    data.applications.second = waiting('second', [], { reviewHoldSince: now, autoSubmitEligibleAt: '2026-11-20T20:00:00.000Z' });
  });
  const listings = JSON.parse(readFileSync(path.join(jobsDir, 'listings.json'), 'utf-8'));
  listings.listings.push({ ...listings.listings[0], id: 'second', company: 'Second Co', link: 'https://second.example/1' });
  writeFileSync(path.join(jobsDir, 'listings.json'), JSON.stringify(listings));
  const second = await notify.notifyApplicationsReadyForReview(evening, deps(false));
  assert.equal(second.decision, 'sent');
  assert.match(second.message!, /^2 job applications are drafted/);
  assert.equal((await notify.notifyApplicationsReadyForReview(new Date(2026, 10, 19, 20, 0), deps(false))).decision, 'sent-today');
});

test('a message to a founder goes to Telegram once when its draft is held, and again when it changes', async () => {
  const messageNotify = await import('../src/app/api/jobs/applications/message-notify');
  const message = (answer: string): JobApplicationQuestion => ({
    id: 'msg', prompt: 'Your message', kind: 'text', required: true, multiline: true, resolution: 'auto-resolved', answer,
    section: 'Reach out to Hashim at Held Co', helpText: 'Start a conversation with the team at Held Co.',
    pageUrl: 'https://www.workatastartup.com/jobs/1', discoveredAt: now,
  });
  const form: JobApplicationQuestion = { id: 'why', prompt: 'Why do you want to work here?', kind: 'text', required: true,
    resolution: 'auto-resolved', answer: 'Because.', pageUrl: 'https://jobs.ashbyhq.com/held/1', discoveredAt: now };
  assert.equal(messageNotify.isMessageToAPerson(message('Hey Hashim')), true);
  assert.equal(messageNotify.isMessageToAPerson({ ...form, prompt: 'Note to the hiring manager' }), true);
  assert.equal(messageNotify.isMessageToAPerson(form), false);
  assert.equal(messageNotify.isMessageToAPerson({ ...form, prompt: 'What startup or founder experience do you have?' }), false);
  assert.equal(messageNotify.isMessageToAPerson({ ...message(''), resolution: 'pending' }), false);
  // A company's own form questions on Work at a Startup are not the message.
  for (const prompt of ['Why Verdant?', 'What is your earliest available start date?', 'LinkedIn profile URL']) {
    assert.equal(messageNotify.isMessageToAPerson({ ...message('An answer.'), prompt, section: 'Application questions', helpText: undefined }), false);
  }

  const setDraft = (answer: string) => store.mutateJobApplicationsStore((data) => {
    data.applications = { held: waiting('held', [message(answer), form], { reviewHoldSince: now, autoSubmitEligibleAt: '2026-11-20T15:00:00.000Z' }) };
  });
  await setDraft('Hey Hashim, I am Adamya.');
  const sent: string[][] = [];
  const deps = (fail = false) => ({
    available: () => true, target: async () => '42',
    send: async (args: string[]) => { if (fail) throw new Error('down'); sent.push(args); return 'sent'; },
  });
  assert.equal((await messageNotify.notifyMessagesReadyToSend(new Date(2026, 10, 19, 2, 0), deps())).decision, 'quiet');
  const noon = new Date(2026, 10, 19, 12, 0);
  assert.equal((await messageNotify.notifyMessagesReadyToSend(noon, deps(true))).decision, 'failed');
  const first = await messageNotify.notifyMessagesReadyToSend(noon, deps());
  assert.equal(first.decision, 'sent');
  assert.equal(first.messages.length, 1);
  const lines = first.messages[0].split('\n');
  assert.equal(lines[0], 'Ready to send: your message to Held Co (Engineer)');
  assert.match(lines[1], /^It sends itself /);
  assert.deepEqual(lines.slice(3, 8), [
    'Reach out to Hashim at Held Co', 'Asked: Your message: Start a conversation with the team at Held Co.', '',
    'What OpenClaw will send:', 'Hey Hashim, I am Adamya.',
  ]);
  assert.equal((await messageNotify.notifyMessagesReadyToSend(noon, deps())).decision, 'nothing');
  await setDraft('Hey Hashim, a better draft.');
  const again = await messageNotify.notifyMessagesReadyToSend(noon, deps());
  assert.match(again.messages[0], /^Changed draft: your message to Held Co[^]*a better draft\./);
  assert.equal(sent.length, 2);

  // Twice a day until it sends: from 09:00 and from 17:00, not for a draft sent in the last few hours.
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 5);
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(19, 14), deps())).decision, 'nothing');
  const evening = await messageNotify.notifyMessagesReadyToSend(at(19, 17), deps());
  assert.equal(evening.decision, 'sent');
  assert.deepEqual(evening.messages[0].split('\n').map((line) => line.replace(/sends .*$/, 'sends')), [
    '1 message to founders is drafted and waiting to send', '• Held Co, Engineer: sends', '  “Hey Hashim, a better draft.”',
    'Read or change them: ' + evening.messages[0].split('Read or change them: ')[1],
  ]);
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(19, 20), deps())).decision, 'nothing');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 8), deps())).decision, 'nothing');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 9), deps(true))).decision, 'failed');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 9), deps())).decision, 'sent');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 12), deps())).decision, 'nothing');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 17), deps())).decision, 'sent');
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(20, 21), deps())).decision, 'nothing');
  assert.equal(sent.length, 5);
  // Once it is sent to the founder there is nothing to remind about.
  await store.mutateJobApplicationsStore((data) => { data.applications.held.status = 'submitted'; });
  assert.equal((await messageNotify.notifyMessagesReadyToSend(at(21, 9), deps())).decision, 'nothing');
});
