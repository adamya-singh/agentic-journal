import { expect, type AppCheck, type Doors } from '../kit/checks';
import { sky } from '../worlds/home';
import { claimTask, workReport } from '../worlds/tasks';
import { BOOKING_COMPANY, BOOKING_ROLE, bookingStep, employerEmails, newYork, threadOf } from '../worlds/jobs';

// The Dec 11 2026 case, with dates moved to now: Lakeview Systems invited him to a pre-screen three days ago, which
// made one step, "Schedule Lakeview Systems pre-screen (…)", due the next day. He booked it that evening, on time,
// for tomorrow 11:00-11:30 AM New York. Once that is known (OpenClaw with proof, the employer's confirmation, or his
// yes to OpenClaw's question), Sunrise must not show the booking step as overdue, the job must show it done when he
// booked it, and "Attend …" must stand on the sky at its own day and time, once. Booking is not holding the interview.

type W = Awaited<ReturnType<ReturnType<typeof bookingStep>>>;
type SkyItem = { id: string; title: string; due: string };
type Row = { id: string; milestones: { kind: string; occurredAt: string }[] };

const booking = bookingStep(3);
/** When he booked it: the evening of the day the booking step was due. */
const bookedAt = (d: Doors) => newYork(d.today(-2), '19:31');
/** The pre-screen he booked: tomorrow, 11:00-11:30 AM New York. */
const meeting = (d: Doors) => ({ day: d.today(1), start: '11:00', end: '11:30' });
const ATTEND = `Attend ${BOOKING_COMPANY} pre-screen (${BOOKING_ROLE})`;

/** What OpenClaw's chat sends once it has read the employer's confirmation (POST /api/tasks/progress). */
const openClawReports = (d: Doors, w: W) => d.post('/api/tasks/progress', {
  taskId: w.job, did: `Adamya booked the ${BOOKING_COMPANY} pre-screen; ${BOOKING_COMPANY} confirmed it by email.`,
  stepDone: { taskId: w.stepId, at: bookedAt(d), proof: `${BOOKING_COMPANY} email "Your pre-screen is confirmed"` },
  nextStep: { text: ATTEND, dueDate: meeting(d).day, dueTimeStart: meeting(d).start, dueTimeEnd: meeting(d).end },
});

/** The pre-screen was booked for yesterday 11:00-11:30 AM New York, and is still an open step of the job. */
const held = (d: Doors) => ({ day: d.today(-1), start: '11:00', end: '11:30' });
async function bookedYesterday(d: Doors, w: W) {
  await d.post('/api/tasks/progress', {
    taskId: w.job, did: `${BOOKING_COMPANY} confirmed the pre-screen by email.`,
    stepDone: { taskId: w.stepId, at: bookedAt(d), proof: `${BOOKING_COMPANY} email "Your pre-screen is confirmed"` },
    nextStep: { text: ATTEND, dueDate: held(d).day, dueTimeStart: held(d).start, dueTimeEnd: held(d).end },
  });
  const screen = (await threadOf(d, w.jobId)).steps.find((s) => s.open);
  expect(screen, 'The booked pre-screen is not an open step of the job before it is reported held.');
  return screen;
}

/** The pre-screen is done at its end, and the job waits on `on`: in its thread, in OpenClaw's tray, and nowhere as late. */
async function waitsOn(d: Doors, w: W, screen: { taskId: string; text: string }, on: string) {
  const thread = await threadOf(d, w.jobId);
  const done = thread.steps.find((s) => s.taskId === screen.taskId);
  expect(done && !done.open, `“${screen.text}” is still open after it was shown to be held.`);
  expect(Date.parse(done.completedAt ?? '') === Date.parse(newYork(held(d).day, held(d).end)),
    `“${screen.text}” reads done at ${done.completedAt}, not at its end (${held(d).day} ${held(d).end} New York).`);
  expect(thread.waiting?.on === on, `The job waits on “${thread.waiting?.on ?? 'nobody'}” after the pre-screen, not on Priya Raman.`);
  const { waiting } = (await d.get('/api/tasks/work')).data as { waiting: { taskId: string; on: string }[] };
  expect(waiting.some((one) => one.taskId === w.job && one.on === on), 'OpenClaw’s tray does not list the job as waiting on Priya Raman.');
  const { standing, horizon } = await dated(d);
  const late = [...standing, ...horizon.stale as SkyItem[]].filter((i) => thread.steps.some((s) => s.taskId === i.id));
  expect(late.length === 0, `Sunrise still shows ${late.map((i) => `“${i.title}”`).join(', ')} for a job that only waits on the recruiter.`);
}

/** OpenClaw's Python CLI marks a step done, writing the files itself: nothing on the Journal's server sees it. */
const doneFromCli = (d: Doors, taskId: string) =>
  d.cli('agentic-journal', 'tools.py', 'set-completed', '--task-id', taskId, '--list-type', 'have-to-do', '--date', d.today(), '--completed', 'true');
/** How often the Jobs overview says the interview was held. */
const heldRecords = async (d: Doors, w: W) =>
  ((await d.get('/api/jobs/overview')).rows as Row[]).find((r) => r.id === w.jobId)?.milestones.filter((m) => m.kind === 'interview-completed').length ?? 0;

/** Every task on the dated side of the sky, overdue and waiting ones included. */
async function dated(d: Doors) {
  const { horizon } = await sky(d);
  return {
    horizon,
    all: [horizon.holds, horizon.items, horizon.further, horizon.stale, horizon.waiting].flat() as SkyItem[],
    standing: [horizon.holds, horizon.items, horizon.further].flat() as SkyItem[],
  };
}

/** The booking step is done when he booked it, and "Attend …" stands on the sky at `at` (New York day and time), once. */
async function advanced(d: Doors, w: W, at: { day: string; start: string; end?: string }) {
  const { horizon, all, standing } = await dated(d);
  expect(!all.some((i) => i.id === w.stepId), `“${w.stepText}” still shows on Sunrise as yours to do or overdue after the pre-screen was booked.`);
  const thread = await threadOf(d, w.jobId);
  const done = thread.steps.find((s) => s.taskId === w.stepId);
  expect(done && !done.open && horizon.cleared.some((c: { id: string }) => c.id === w.stepId), `“${w.stepText}” is not done after the pre-screen was booked.`);
  expect(Date.parse(done.completedAt ?? '') === Date.parse(bookedAt(d)),
    `“${w.stepText}” reads done at ${done.completedAt}, not when he booked it (${bookedAt(d)}): it looks late.`);
  const next = thread.steps.filter((s) => s.open && s.taskId !== w.stepId);
  expect(next.length > 0, 'No next step was made for the booked pre-screen: the job’s thread has nothing after the booking.');
  expect(next.length === 1, `The job’s thread has ${next.length} next steps after the booking, not one: ${next.map((s) => `“${s.text}”`).join(', ')}.`);
  const [attend] = next;
  expect(/^Attend /.test(attend.text), `The next step after booking is “${attend.text}”, not attending the pre-screen.`);
  const shown = standing.find((i) => i.id === attend.taskId);
  expect(shown, `“${attend.text}” is not on Sunrise.`);
  expect(Date.parse(shown.due) === Date.parse(newYork(at.day, at.start)),
    `“${attend.text}” stands on Sunrise at ${shown.due}, not at the booked time (${at.day} ${at.start} New York).`);
  expect(attend.dueDate === at.day && attend.dueTime === (at.end ? `${at.start}–${at.end}` : at.start),
    `The job’s thread shows “${attend.text}” on ${attend.dueDate} ${attend.dueTime ?? ''}, not at the booked ${at.day} ${at.start}${at.end ? `–${at.end}` : ''}.`);
  const attends = all.filter((i) => /^Attend /.test(i.title));
  expect(attends.length === 1, `Sunrise shows ${attends.length} “Attend …” tasks for the one booked pre-screen.`);
}

export default {
  result: 'jobs.step-advances',
  ways: {
    async 'OpenClaw reports the booking with the confirmation email as proof, twice'(d) {
      const w = await booking(d);
      await openClawReports(d, w);
      await openClawReports(d, w);
      await advanced(d, w, meeting(d));
    },
    async 'the employer’s confirmation email states the booked time, then a later email moves it'(d) {
      const w = await booking(d);
      const confirmation = {
        listingId: w.jobId, stage: 'interview', interviewRound: 'Pre-screen', from: 'Lakeview Systems Recruiting <recruiting@lakeview-systems.example>',
        subject: 'Your Lakeview Systems pre-screen is confirmed', summary: 'Lakeview Systems confirms the pre-screen time he booked.',
      };
      await employerEmails(d, {
        ...confirmation, receivedAt: bookedAt(d),
        interviewAt: newYork(meeting(d).day, meeting(d).start), interviewEndsAt: newYork(meeting(d).day, meeting(d).end),
      });
      await advanced(d, w, meeting(d));
      // A day later they move it to the day after tomorrow at 2 PM.
      const moved = { day: d.today(2), start: '14:00' };
      await employerEmails(d, {
        ...confirmation, subject: 'Rescheduled: your Lakeview Systems pre-screen', summary: 'Lakeview Systems moved the pre-screen.',
        receivedAt: newYork(d.today(-1), '09:00'), interviewAt: newYork(moved.day, moved.start),
      });
      await advanced(d, w, moved);
    },
    async 'OpenClaw only says it took place: nothing moves until his yes, and his yes does both'(d) {
      const w = await booking(d);
      const { asked } = (await d.post('/api/tasks/progress', {
        taskId: w.job, did: `Adamya says he booked the ${BOOKING_COMPANY} pre-screen on their scheduling page.`,
        happened: { taskId: w.stepId, at: bookedAt(d) },
        nextStep: { text: ATTEND, dueDate: meeting(d).day, dueTimeStart: meeting(d).start, dueTimeEnd: meeting(d).end },
      })).data;
      const question = ((await d.get(`/api/tasks/work?taskId=${w.job}`)).data.record?.items as { id: string; status: string; text: string }[] ?? [])
        .find((i) => i.status === 'pending');
      expect(asked && question, 'OpenClaw said the booking took place without proof, and you were not asked to confirm it.');
      const before = await threadOf(d, w.jobId);
      expect(before.steps.find((s) => s.taskId === w.stepId)?.open, `“${w.stepText}” was marked done before you said yes.`);
      expect(!before.steps.some((s) => s.open && s.taskId !== w.stepId) && !(await dated(d)).all.some((i) => /^Attend /.test(i.title)),
        'The “Attend …” step was made before you said yes.');
      await d.post('/api/tasks/work/answer', { taskId: w.job, itemId: question.id, decision: 'approve' });
      await advanced(d, w, meeting(d));
    },
    async 'Undo puts the booking step back and takes the Attend step away'(d) {
      const w = await booking(d);
      await openClawReports(d, w);
      await d.post('/api/jobs/thread/advance/undo', { listingId: w.jobId });
      const { horizon, all } = await dated(d);
      expect(all.some((i) => i.id === w.stepId) && !horizon.cleared.some((c: { id: string }) => c.id === w.stepId),
        `After Undo, “${w.stepText}” is not open on Sunrise again.`);
      const thread = await threadOf(d, w.jobId);
      expect(thread.steps.find((s) => s.taskId === w.stepId)?.open, `After Undo, the job’s thread still shows “${w.stepText}” as done.`);
      const left = thread.steps.filter((s) => s.open && s.taskId !== w.stepId);
      expect(!left.length && !all.some((i) => /^Attend /.test(i.title)), 'After Undo, the “Attend …” step is still there.');
      const row = ((await d.get('/api/jobs/overview')).rows as Row[]).find((r) => r.id === w.jobId);
      expect(!row?.milestones.some((m) => m.kind === 'interview-scheduled'), 'After Undo, the Jobs overview still shows the pre-screen as scheduled.');
    },
    // The Dec 14 2026 Oracle case: the pre-screen's confirmation carried no time, so its booking step stayed open; the
    // pre-screen was held, and then the employer confirmed the NEXT round, a technical interview, with its time.
    async 'a later round’s confirmation arrives while the earlier booking step is still open'(d) {
      const w = await booking(d);
      const recruiting = { listingId: w.jobId, stage: 'interview', from: 'Lakeview Systems Recruiting <recruiting@lakeview-systems.example>' };
      await employerEmails(d, {
        ...recruiting, interviewRound: 'Pre-screen', receivedAt: bookedAt(d),
        subject: 'Lakeview Systems Pre-Screen Confirmation', summary: 'Lakeview Systems confirms the pre-screen he booked.',
      });
      const technical = { day: d.today(7), start: '15:15', end: '16:15' };
      const TECH = 'Technical interview (LeetCode DSA whiteboard)';
      await employerEmails(d, {
        ...recruiting, interviewRound: TECH, receivedAt: newYork(d.today(-1), '16:37'),
        subject: 'Lakeview Systems Interview Confirmation', summary: 'Lakeview Systems confirms his technical interview.',
        interviewAt: newYork(technical.day, technical.start), interviewEndsAt: newYork(technical.day, technical.end),
      });
      const at = Date.parse(newYork(technical.day, technical.start));
      const { all } = await dated(d);
      const attend = all.find((i) => /^Attend .*technical interview/i.test(i.title));
      expect(attend, `No “Attend … technical interview” step is on Sunrise after ${BOOKING_COMPANY} confirmed it: ${all.map((i) => `“${i.title}”`).join(', ') || 'nothing dated'}.`);
      expect(Date.parse(attend.due) === at, `“${attend.title}” stands on Sunrise at ${attend.due}, not at the confirmed ${technical.day} ${technical.start} New York.`);

      const thread = await threadOf(d, w.jobId);
      const names = thread.rounds.map((r) => `“${r.name}”${r.at ? ` at ${r.at}` : ''} (${r.state})`).join(', ');
      const tech = thread.rounds.find((r) => /technical/i.test(r.name));
      expect(tech, `The job’s thread has no technical interview round: ${names}.`);
      expect(Date.parse(tech.at ?? '') === at, `The job’s thread shows the technical interview at ${tech.at ?? 'no time'}, not at the confirmed ${technical.day} ${technical.start}: ${names}.`);
      expect(tech.state === 'upcoming', `The job’s thread shows the technical interview, a week away, as ${tech.state}, not upcoming: ${names}.`);
      expect(tech.stepTaskId === attend.id, `The technical interview round’s step is not “${attend.title}”: ${names}.`);
      const prescreen = thread.rounds.find((r) => /pre-?screen/i.test(r.name));
      expect(prescreen && prescreen.id !== tech.id,
        `The pre-screen is gone from the job’s thread: it was renamed or merged into the technical interview: ${names}.`);
      expect(prescreen.stepTaskId !== attend.id, `The job’s thread ties “${attend.title}” to the pre-screen round: ${names}.`);
    },
    // The Dec 22 2026 Lakeview Systems case: the screen was held, what comes next is the recruiter's to send, and the job stood still.
    async 'the pre-screen was held yesterday and the recruiter has to write next'(d) {
      const w = await booking(d);
      const screen = await bookedYesterday(d, w);
      const on = 'Priya Raman, for the live coding link';
      await d.post('/api/tasks/progress', {
        taskId: w.job, did: 'The pre-screen went well; Priya Raman sends the live coding link next.', waitingOn: on,
        stepDone: { taskId: screen.taskId, proof: 'The call’s transcript, 11:00 to 11:31' },
      });
      await waitsOn(d, w, screen, on);
    },
    async 'he accepts OpenClaw’s check on the overdue pre-screen: it was held, and the recruiter has to write next'(d) {
      const w = await booking(d);
      const screen = await bookedYesterday(d, w);
      const on = 'Priya Raman, for the live coding link';
      await d.openClawAnswers(JSON.stringify({
        verdict: 'done', completedAt: newYork(held(d).day, held(d).end), reason: 'The pre-screen was held yesterday.',
        evidence: ['Omi transcript of the call, 11:00 to 11:31'], next: { kind: 'wait', on },
      }));
      const { id } = (await d.post('/api/tasks/late-check', { action: 'create', taskId: screen.taskId })).record;
      let check: { status: string } | undefined;
      for (let tries = 0; tries < 40; tries++) {
        check = ((await d.get('/api/tasks/late-check')).data.records as { id: string; status: string }[]).find((r) => r.id === id);
        if (check?.status !== 'thinking') break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(check?.status === 'proposed', `OpenClaw’s check on the pre-screen was not put to you (${check?.status ?? 'gone'}).`);
      expect((await threadOf(d, w.jobId)).steps.find((s) => s.taskId === screen.taskId)?.open, `“${screen.text}” was marked done before you accepted the check.`);
      await d.post('/api/tasks/late-check', { action: 'accept', id });
      await waitsOn(d, w, screen, on);
      expect(await heldRecords(d, w) === 1, 'After you accepted the check, the Jobs overview does not say once that the pre-screen was held.');
    },
    async 'OpenClaw’s command line marks the pre-screen done: five minutes later it reads held, and OpenClaw is given the job once to find what follows'(d) {
      const w = await booking(d);
      const screen = await bookedYesterday(d, w);
      await d.fiveMinutesPass();
      expect(!(await claimTask(d)), 'OpenClaw was given a job to work on before anything was finished.');
      await doneFromCli(d, screen.taskId);
      await d.fiveMinutesPass();
      const records = await heldRecords(d, w);
      expect(records === 1, `Five minutes after the command line marked “${screen.text}” done, the Jobs overview says ${records} times that it was held, not once.`);
      const claim = (await d.post('/api/tasks/work/claim', {})).data as { taskId: string; lease: { token: string }; rules: string[] } | null;
      expect(claim?.taskId === w.job, `“${screen.text}” is done and nobody said what follows, and OpenClaw was not given the job to find out (${claim ? `it was given ${claim.taskId}` : 'nothing to do'}).`);
      expect(claim.rules.some((rule) => rule.includes(screen.taskId) && rule.includes('/api/tasks/progress')), 'OpenClaw was given the job without being told which step is done and how to say what follows it.');
      await workReport(d, { taskId: claim.taskId, token: claim.lease.token }, 'rest', { why: 'Nothing found on what comes next.' });
      await d.fiveMinutesPass();
      await d.fiveMinutesPass();
      expect(!(await claimTask(d)), 'OpenClaw looked once for what follows the pre-screen and was given the job again for the same step.');
      expect(await heldRecords(d, w) === 1, 'The Jobs overview says more than once that the pre-screen was held.');
    },
    async 'a pre-screen finished before the Journal began to look at finished steps is left alone'(d) {
      const w = await booking(d);
      const screen = await bookedYesterday(d, w);
      await doneFromCli(d, screen.taskId);
      await d.fiveMinutesPass();
      await d.fiveMinutesPass();
      expect(await heldRecords(d, w) === 0 && !(await claimTask(d)), 'A step finished before the Journal’s first look at finished steps was recorded again or handed to OpenClaw.');
    },
    async 'the Jobs overview and the thread show the booked time, not an interview held'(d) {
      const w = await booking(d);
      await openClawReports(d, w);
      const at = Date.parse(newYork(meeting(d).day, meeting(d).start));
      const row = ((await d.get('/api/jobs/overview')).rows as Row[]).find((r) => r.id === w.jobId);
      expect(row, 'The job is not on the Jobs overview.');
      expect(!row.milestones.some((m) => m.kind === 'interview-completed'), 'The Jobs overview says the interview was held when only its time was booked.');
      expect(row.milestones.some((m) => m.kind === 'interview-scheduled' && Date.parse(m.occurredAt) === at),
        'The Jobs overview does not show the pre-screen as scheduled at the booked time.');
      const round = (await threadOf(d, w.jobId)).rounds.find((r) => /pre-screen/i.test(r.name));
      expect(round && Date.parse(round.at ?? '') === at, 'The job’s thread does not show the pre-screen round at the booked time.');
    },
  },
} satisfies AppCheck;
