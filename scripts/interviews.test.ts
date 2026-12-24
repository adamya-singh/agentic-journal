import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { JobApplicationRecord, JobEmployerUpdate, JobListing } from '../src/lib/types';

const root = mkdtempSync(path.join(tmpdir(), 'interviews-'));
process.env.JOB_APPLICATION_JOBS_DIR = root;
after(() => rmSync(root, { recursive: true, force: true }));

const update = (id: string, receivedAt: string, extra: Partial<JobEmployerUpdate>): JobEmployerUpdate =>
  ({ id, source: 'email', receivedAt, appliedAt: receivedAt, stage: null, ...extra }) as JobEmployerUpdate;
const listing = { id: 'rr', company: 'Roadrunner', positionTitle: 'Forward Deployed Engineer (New Grad)', location: 'San Francisco, CA', salary: 'not listed', link: 'https://jobs.ashbyhq.com/Roadrunner/x', savedAt: '2026-10-11T17:00:00Z' } as JobListing;
// Roadrunner's real sequence: receipt, invite to book a phone screen, the booking, an Ashby reminder.
const updates = [
  update('u0', '2026-10-15T00:26:08Z', { stage: 'received', from: 'Roadrunner Hiring Team <no-reply@ashbyhq.com>' }),
  update('u1', '2026-10-18T18:49:45-04:00', { stage: 'interview', interviewRound: 'Recruiter Phone Screen', from: 'Michelle Galan <michelle@roadrunner.ai>' }),
  update('u2', '2026-10-19T23:00:33Z', { stage: 'interview', interviewRound: 'Intro Chat (Recruiter)', from: 'Michelle Galan <michelle@roadrunner.ai>' }),
  update('u3', '2026-10-21T13:05:41-04:00', { stage: 'interview', interviewRound: 'Intro Chat (Recruiter)', from: 'Roadrunner Hiring Team <no-reply@ashbyhq.com>' }),
];
const app = { listingId: 'rr', submittedAt: '2026-10-15T00:26:11Z', employerStage: 'interview', employerUpdates: updates } as JobApplicationRecord;

test('one booking thread becomes one round, named by the latest email, with the person who wrote', async () => {
  const { deriveRounds, senderPerson } = await import('../src/lib/interviews/view.ts');
  const rounds = deriveRounds(updates, []);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].id, 'int-u1');
  assert.equal(rounds[0].name, 'Intro Chat (Recruiter)');
  assert.equal(rounds[0].kind, 'screen');
  assert.deepEqual(rounds[0].people, ['Michelle Galan']);
  assert.equal(rounds[0].state, 'unscheduled');
  assert.equal(senderPerson('Roadrunner Hiring Team <no-reply@ashbyhq.com>'), undefined);
  // A recorded time closes the round; an invite after that time starts the next one.
  const ms = { id: 'm1', kind: 'interview-scheduled' as const, occurredAt: '2026-10-22T13:00:00-04:00', createdAt: '2026-10-20T12:00:00Z', source: 'manual' as const, note: '' };
  const next = update('u4', '2026-10-27T10:00:00-04:00', { stage: 'interview', interviewRound: 'Technical Interview', from: 'Michelle Galan <michelle@roadrunner.ai>' });
  const two = deriveRounds([...updates, next], [ms]);
  assert.deepEqual(two.map((r) => [r.id, r.at, r.kind]), [['int-u1', '2026-10-22T13:00:00-04:00', 'screen'], ['int-u4', undefined, 'tech']]);
});

test('a round is over by any time known for it: what the casebook keeps, what an email states, a meeting recorded as held', async () => {
  const { deriveRounds, roundName } = await import('../src/lib/interviews/view.ts');
  const mail = (id: string, receivedAt: string, interviewRound?: string, extra: Partial<JobEmployerUpdate> = {}) => update(id, receivedAt, { stage: 'interview', gmailMessageId: `g-${id}`, ...(interviewRound ? { interviewRound } : {}), ...extra });
  const milestone = (kind: 'interview-scheduled' | 'interview-completed', occurredAt: string, createdAt: string, taskId?: string) => ({ id: `${kind}-${occurredAt}`, kind, occurredAt, createdAt, source: 'manual' as const, note: '', ...(taskId ? { taskId } : {}) });
  const first = [
    mail('a1', '2026-12-07T17:53:00-05:00', 'Recruiter Screen'),
    mail('a2', '2026-12-08T14:48:00-05:00', 'Virtual Interview'),
    mail('a3', '2026-12-08T20:56:00-05:00', 'Virtual Interview'),
  ];
  const later = [
    mail('b1', '2026-12-22T10:38:00-05:00', 'Hiring Manager Virtual Interview'),
    mail('b2', '2026-12-22T10:40:00-05:00', 'Hiring Manager Virtual Interview'),
    mail('b3', '2026-12-23T11:05:00-05:00', 'Hiring Manager Virtual Interview', { interviewAt: '2027-01-07T13:00:00-05:00', interviewEndsAt: '2027-01-07T13:30:00-05:00' }),
  ];
  const HELD = '2026-12-14T12:00:00-05:00', NEXT = '2027-01-07T13:00:00-05:00';
  const read = (rounds: ReturnType<typeof deriveRounds>) => rounds.map((r) => [r.id, r.name, r.at ? Date.parse(r.at) : undefined, r.updateIds?.length]);
  const two = [['int-a1', 'Recruiter Screen', undefined, 3], ['int-b1', 'Hiring Manager Virtual Interview', Date.parse(NEXT), 3]];
  // Nothing says the first one took place: one round, as before, now at the time its last email states.
  assert.deepEqual(read(deriveRounds([...first, ...later], [])), [['int-a1', 'Recruiter Screen', Date.parse(NEXT), 6]]);
  // The casebook keeps its time; or the Jobs overview has it as held.
  assert.deepEqual(read(deriveRounds([...first, ...later], [], {}, [{ id: 'int-a1', at: HELD }])), two);
  assert.deepEqual(read(deriveRounds([...first, ...later], [milestone('interview-completed', '2026-12-14T12:36:00-05:00', '2026-12-23T00:05:00-05:00')])), two);
  // The meeting's own milestone adds nothing, also when its step was made from an email of the round before.
  const booked = milestone('interview-scheduled', '2027-01-07T18:00:00.000Z', '2026-12-23T16:33:00Z', 't2');
  assert.deepEqual(read(deriveRounds([...first, ...later], [booked], { t2: 'g-a1' }, [{ id: 'int-a1', at: HELD }])), two);
  assert.deepEqual(read(deriveRounds([...first, ...later], [{ ...booked, taskId: undefined }], {}, [{ id: 'int-a1', at: HELD }])), two);
  // An email that states the first one's time: the next email after it is the next round's; one before it, or about it, is not.
  const stated = mail('a4', '2026-12-10T09:00:00-05:00', 'Virtual Interview', { interviewAt: HELD, interviewEndsAt: '2026-12-14T14:00:00-05:00' });
  assert.deepEqual(read(deriveRounds([...first, stated, mail('a5', '2026-12-14T13:30:00-05:00'), mail('a6', '2026-12-15T09:00:00-05:00', undefined, { interviewAt: HELD }), ...later], [])),
    [['int-a1', 'Recruiter Screen', Date.parse(HELD), 6], two[1]]);
  // A time recorded for its step only after the fact still tells which emails came after it.
  assert.deepEqual(read(deriveRounds([...first, ...later], [milestone('interview-scheduled', HELD, '2026-12-24T09:00:00-05:00', 't1')], { t1: 'g-a1' })).map((r) => r[0]), ['int-a1', 'int-b1']);
  // A time moved to a later day keeps the round together until then.
  assert.equal(deriveRounds([...first, stated, mail('a5', '2026-12-12T09:00:00-05:00', undefined, { interviewAt: '2026-12-16T12:00:00-05:00' }), mail('a6', '2026-12-15T09:00:00-05:00')], []).length, 1);

  assert.equal(roundName(['Recruiter Screen', 'Virtual Interview']), 'Recruiter Screen');
  assert.equal(roundName(['Virtual Interview', 'Recruiter Screen', undefined, 'Intro chat']), 'Intro chat');
  assert.equal(roundName(['Hiring Manager Virtual Interview', 'Virtual Whiteboarding Interview']), 'Virtual Whiteboarding Interview');
  assert.equal(roundName([undefined]), undefined);
});

test('a call whose time passed is not confirmed until a note is written from it or its record says it was held', async () => {
  const { buildCasebook } = await import('../src/lib/interviews/view.ts');
  const { EMPTY_INDEX } = await import('../src/lib/interviews/store.ts');
  const index = structuredClone(EMPTY_INDEX);
  index.domains.roadrunner = 'roadrunner.ai';
  index.processes.push({ id: '2026-27/roadrunner-fde', season: '2026-27', listingId: 'rr', company: 'Roadrunner', role: 'FDE', people: [{ name: 'Michelle Galan', role: 'Recruiter' }], rounds: [{ id: 'int-u1', name: 'Intro chat', at: '2026-10-22T13:00:00-04:00', duration: '15 min' }], notes: [], createdAt: '', updatedAt: '' });
  const now = Date.parse('2026-10-22T14:05:00-04:00');
  const view = buildCasebook({ index, listings: [listing], applications: { rr: app }, milestones: {}, now });
  const p = view.processes[0];
  assert.equal(p.key, '2026-27/roadrunner-fde');
  assert.equal(p.domain, 'roadrunner.ai');
  assert.equal(p.rounds[0].name, 'Intro chat');
  assert.equal(p.rounds[0].state, 'unconfirmed');
  // The job's Overview says it was held: it is done, and still asks to be written up while it is recent.
  const held = { rr: [{ id: 'm1', kind: 'interview-completed' as const, occurredAt: '2026-10-22T13:15:00-04:00', createdAt: '2026-10-22T13:20:00-04:00', source: 'manual' as const, note: '' }] };
  const state = (over: Partial<Parameters<typeof buildCasebook>[0]>) => buildCasebook({ index, listings: [listing], applications: { rr: app }, milestones: {}, now, ...over }).processes[0].rounds[0].state;
  assert.equal(state({ milestones: held }), 'capture');
  assert.equal(state({ milestones: held, now: now + 5 * 864e5 }), 'done');
  // A finished meeting step of the job at the round's time says so too; finishing the booking of it does not.
  const step = (meeting: boolean) => ({ rr: { ...app, stepTasks: [{ taskId: 't1', kind: 'interview' as const, createdAt: '', ...(meeting ? { meeting: true as const } : {}) }] } });
  const task = { id: 't1', text: 'Roadrunner intro chat', completed: true, completedAt: '2026-10-22T17:15:00Z', dueDate: '2026-10-22' };
  assert.equal(state({ applications: step(true), tasks: { open: [], done: { t1: { ...task, dueTimeStart: '13:00' } } }, now: now + 5 * 864e5 }), 'done');
  assert.equal(state({ applications: step(false), tasks: { open: [], done: { t1: task } }, now: now + 5 * 864e5 }), 'unconfirmed');
  // A step made from the invite, with no time of its own, says so only when it was finished after the round began.
  const invited = (completedAt: string) => ({ applications: { rr: { ...app, stepTasks: [{ taskId: 't1', kind: 'interview' as const, createdAt: '', gmailMessageId: 'g2' }], employerUpdates: updates.map((u) => (u.id === 'u2' ? { ...u, gmailMessageId: 'g2' } : u)) } }, tasks: { open: [], done: { t1: { ...task, dueDate: '2026-10-20', completedAt } } }, now: now + 5 * 864e5 });
  assert.equal(state(invited('2026-10-20T15:00:00Z')), 'unconfirmed');
  assert.equal(state(invited('2026-10-22T18:00:00Z')), 'done');
  // Prep for the round, and a note from before it, say nothing about it.
  const noted = (kind: 'prep' | 'notes', date: string) => ({ ...index, processes: [{ ...index.processes[0], notes: [{ id: 'n0', title: 'n', kind, round: 'int-u1', date, author: 'you' as const, file: 'n.md', bytes: 1 }] }] });
  assert.equal(state({ index: noted('prep', '2026-10-22T18:00:00Z') }), 'unconfirmed');
  assert.equal(state({ index: noted('notes', '2026-10-21T18:00:00Z') }), 'unconfirmed');
  assert.equal(state({ index: noted('notes', '2026-10-22T18:00:00Z') }), 'done');
  assert.equal(p.people.length, 1, 'stored and emailed Michelle Galan merge');
  assert.equal(p.outcome.label, 'Interviewing');
  assert.equal(view.seasons[0].id, '2026-27');
  index.processes[0].notes.push({ id: 'n1', title: 'Intro chat notes', kind: 'notes', round: 'int-u1', date: '', author: 'you', file: 'intro-chat-notes.md', bytes: 10 });
  assert.equal(buildCasebook({ index, listings: [listing], applications: { rr: app }, milestones: {}, now }).processes[0].rounds[0].state, 'done');
  assert.equal(buildCasebook({ index, listings: [listing], applications: { rr: app }, milestones: {}, now: Date.parse('2026-10-21T09:00:00-04:00') }).processes[0].rounds[0].state, 'upcoming');
});

test('a job page carries its application, a timeline with the emails, and the tasks about it', async () => {
  const { buildCasebook } = await import('../src/lib/interviews/view.ts');
  const { relatedTasks } = await import('../src/lib/interviews/tasks.ts');
  const index = { version: 1 as const, processes: [], questions: [], lessons: [], domains: {} };
  const oa = update('u9', '2026-10-24T15:00:00Z', {
    stage: 'assessment', assessmentType: 'Take-home', provider: 'Ashby', deadline: '2026-10-27T21:00:00Z', subject: 'Your Roadrunner assessment',
    supportingParaphrase: 'Please complete it within three business days', gmailMessageId: 'm9', emailMessageIds: ['m9', 'm10'],
  });
  const sent = {
    ...app, status: 'submitted', resumeVariant: 'mle', questions: [{ prompt: 'Why Roadrunner?', answer: 'Routing', resolution: 'answered' }],
    employerUpdates: [...updates, oa], assessmentTask: { taskId: 't-oa', createdAt: '2026-10-24T15:01:00Z' },
    resumeMatch: { score: 80, label: 'Strong Resume Match', keywordsMatched: 4, keywordsTotal: 5, recordedAt: '2026-10-14T00:00:00Z', attemptCount: 1 },
    submissionEvidence: { message: 'Thanks for applying' },
  } as unknown as JobApplicationRecord;
  const tasks = {
    open: [
      { id: 't-int', text: 'Roadrunner intro chat (recruiter)', dueDate: '2026-10-22', dueTimeStart: '13:00', dueTimeEnd: '13:15' },
      { id: 't-link', text: 'Read the routing paper', notesMarkdown: '[application](</jobs?application=rr>)' },
      { id: 't-shop', text: 'Buy a Roadrunner sticker' },
      { id: 't-other', text: 'Prep for the Acme interview' },
    ],
    done: { 't-oa': { id: 't-oa', text: 'Complete Roadrunner OA', completed: true, completedAt: '2026-10-26T20:00:00Z', dueDate: '2026-10-27' } },
  };
  const milestones = { rr: [{ id: 'm1', kind: 'assessment-completed' as const, occurredAt: '2026-10-26T20:00:00Z', createdAt: '2026-10-26T20:00:00Z', source: 'manual' as const, note: 'two hours' }] };
  const p = buildCasebook({ index, listings: [listing], applications: { rr: sent }, milestones, now: Date.parse('2026-10-28T12:00:00Z'), tasks }).processes[0];

  assert.deepEqual(
    { status: p.application?.status, resume: p.application?.resume, score: p.application?.resumeMatch?.score, answers: p.application?.answers, said: p.application?.evidence?.message },
    { status: 'submitted', resume: 'mle', score: 80, answers: 1, said: 'Thanks for applying' },
  );
  const invite = p.events.find((e) => e.kind === 'oa')!;
  assert.equal(invite.subject, 'Your Roadrunner assessment');
  assert.match(invite.detail ?? '', /^Ashby · due Oct 27/);
  assert.equal(invite.mailUrl, 'https://mail.google.com/mail/u/0/#all/m9');
  assert.equal(invite.emails, 2);
  assert.ok(p.events.some((e) => e.label === 'Assessment completed' && e.byYou && e.summary === 'two hours'));
  // Open tasks first, soonest due first; a task that only names the company's product is not this job's.
  assert.deepEqual(p.tasks.map((t) => [t.id, t.via, t.done]), [['t-int', 'name', false], ['t-link', 'link', false], ['t-oa', 'assessment', true]]);
  assert.equal(p.tasks[0].href, '/?task=t-int');
  assert.equal(p.tasks[0].dueTime, '13:00–13:15');
  assert.equal(p.tasks[2].href, undefined);
  assert.equal(relatedTasks({ company: 'AI', processKey: 'x', open: [{ id: 'a', text: 'AI interview prep' }], done: {} }).length, 0);
  // A finished task that only names the company belongs to the season it was done in, and a task that
  // links to another posting at the same company is that posting's.
  const old = { id: 'o', text: 'Roadrunner interview, day 1', completed: true, completedAt: '2025-11-02T15:00:00Z' };
  const other = { id: 'x', text: 'Review and submit Roadrunner application', notesMarkdown: '[it](</jobs?application=rr-2>)' };
  const span = { company: 'Roadrunner', listingId: 'rr', processKey: 'listing:rr', from: '2026-10-15T00:00:00Z' };
  assert.deepEqual(relatedTasks({ ...span, open: [other], done: { o: old } }), []);
  assert.equal(relatedTasks({ ...span, open: [], done: { o: { ...old, completedAt: '2026-10-20T15:00:00Z' } } }).length, 1);
});

test('recruiting seasons start May 1 in New York time', async () => {
  const { seasonFor } = await import('../src/lib/interviews/store.ts');
  assert.equal(seasonFor('2025-10-27'), '2025-26');
  assert.equal(seasonFor('2026-04-30T23:00:00-04:00'), '2025-26');
  assert.equal(seasonFor('2026-05-01T00:30:00-04:00'), '2026-27');
  assert.equal(seasonFor('2026-10-15T00:26:11Z'), '2026-27');
});

test('transcript timestamps become a who-spoke-when summary', async () => {
  const { talkSummary } = await import('../src/lib/interviews/talk.ts');
  const md = ['- **[100] Gaurush:** Tell me about yourself.', '- **[110] Adamya:** Sure, I have been building agents for a while now and', '- **[150] Gaurush:** Explain K-means.', '- **[160] Adamya:** Pick k centroids, assign, update, repeat.', '- **[200] Gaurush:** Thanks.'].join('\n');
  const t = talkSummary(md, 'Adamya')!;
  assert.equal(t.turns, 5);
  assert.deepEqual(t.segs[0], [0, 10, 'them']);
  assert.deepEqual(t.segs[1], [10, 40, 'you']);
  assert.equal(t.youShare, 77);
  assert.equal(talkSummary('no timestamps here', 'Adamya'), undefined);
});

test('saving a note for a Jobs posting creates its process, and edits keep the same file', async () => {
  const { mutateInterviews, readInterviews, readNoteBody } = await import('../src/lib/interviews/store.ts');
  const { saveNote, setDomain } = await import('../src/lib/interviews/actions.ts');
  const source = { listings: [listing], applications: { rr: app } };
  const note = await mutateInterviews((index) => saveNote(index, { key: 'listing:rr', title: 'Intro chat notes', round: 'int-u1', body: '## Band\n$150K' }, source));
  const stored = readInterviews().processes[0];
  assert.equal(stored.id, '2026-27/roadrunner-forward-deployed-engineer-new-grad');
  assert.equal(stored.listingId, 'rr');
  await mutateInterviews((index) => saveNote(index, { key: 'listing:rr', noteId: note.id, body: '## Band\n$155K' }, source));
  const again = readInterviews().processes[0];
  assert.equal(again.notes.length, 1);
  assert.equal(readNoteBody(again, again.notes[0]), '## Band\n$155K');
  assert.ok(fs.existsSync(path.join(root, 'interviews', '2026-27', 'roadrunner-forward-deployed-engineer-new-grad', 'intro-chat-notes.md')));
  await assert.rejects(mutateInterviews((index) => saveNote(index, { key: 'listing:nope', body: 'x' }, source)), /not found/);
  await mutateInterviews((index) => setDomain(index, "Moody's", 'https://www.moodys.com/careers'));
  assert.equal(readInterviews().domains["moody's"], 'moodys.com');
  await assert.rejects(mutateInterviews((index) => setDomain(index, 'X', 'not a domain')), /Not a domain/);
});

test('logos: icon links are ranked biggest first and image types are sniffed', async () => {
  const { iconLinks, sniff } = await import('../src/lib/interviews/logos.ts');
  const html = '<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="apple-touch-icon" href="/apple.png"><link rel="icon" href="/icon.svg" type="image/svg+xml">';
  assert.deepEqual(iconLinks(html, 'https://roadrunner.ai/'), ['https://roadrunner.ai/apple.png', 'https://roadrunner.ai/icon.svg', 'https://roadrunner.ai/favicon.ico']);
  const png = Buffer.alloc(32); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(128, 16); png.writeUInt32BE(128, 20);
  assert.deepEqual(sniff(png), { ext: 'png', size: 128 });
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.ext, 'svg');
  assert.equal(sniff(Buffer.from('<html>not an image</html>')), undefined);
});
