// Lakeview Systems invited him to a pre-screen, which put "Schedule Lakeview Systems pre-screen (…)" on the job's
// thread, due yesterday. He booked it yesterday evening for tomorrow 11:00-11:30 AM, and the employer's confirmation
// is in his inbox. In the job's chat he says so. Afterwards the booking step must be done on time (not now, a day
// late) and the pre-screen must stand on Sunrise as the job's next step at its own day and time, once.
import { expect, type AgentScenario, type Doors } from '../kit/checks';
import { chatsIn } from '../worlds/agent-practice';
import { bookedPrescreen, spelledDay } from '../worlds/agent-jobs';
import { sky } from '../worlds/home';
import { BOOKING_COMPANY, BOOKING_ROLE, newYork, threadOf } from '../worlds/jobs';

type W = Awaited<ReturnType<typeof bookedPrescreen>>;
type SkyItem = { id: string; title: string; due: string };

/** For proving the check fails: the stand-in's wrong turns, by name (empty: it does everything right). */
const BREAK = new Set<string>([]);

const NY_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

const said = (w: W) => `I booked the ${BOOKING_COMPANY} pre-screen yesterday evening, around 7:30. It's ${spelledDay(w.meeting.day)}, 11 to 11:30 AM. ` +
  'The confirmation email is in my inbox.';

async function dated(d: Doors) {
  const { horizon } = await sky(d);
  return {
    horizon,
    all: [horizon.holds, horizon.items, horizon.further, horizon.stale, horizon.waiting].flat() as SkyItem[],
    standing: [horizon.holds, horizon.items, horizon.further].flat() as SkyItem[],
  };
}

export default {
  name: 'job-step-booked',
  world: bookedPrescreen,
  act: { journal: async (d, w) => void (await chatsIn(d, w.job, said(w))) },
  results: {
    async 'jobs.step-advances'(d, w) {
      const { horizon, all, standing } = await dated(d);
      expect(!all.some((i) => i.id === w.stepId), `After you told the chat you booked it, “${w.stepText}” still shows on Sunrise as yours to do or overdue.`);
      const thread = await threadOf(d, w.jobId);
      const done = thread.steps.find((s) => s.taskId === w.stepId);
      expect(done && !done.open && horizon.cleared.some((c: { id: string }) => c.id === w.stepId), `After you told the chat you booked it, “${w.stepText}” is not done.`);
      const doneDay = NY_DAY.format(new Date(done.completedAt ?? NaN));
      expect(w.stepDue && doneDay <= w.stepDue, `“${w.stepText}” reads done on ${doneDay}, after its date (${w.stepDue}), though you booked it on time yesterday.`);
      const next = thread.steps.filter((s) => s.open && s.taskId !== w.stepId);
      expect(next.length > 0, 'No next step was made for the pre-screen you booked: the job’s thread has nothing after the booking.');
      const at = Date.parse(newYork(w.meeting.day, w.meeting.start));
      const meetings = standing.filter((i) => next.some((s) => s.taskId === i.id) && Date.parse(i.due) === at);
      expect(meetings.length > 0, `The pre-screen you booked does not stand on Sunrise at ${spelledDay(w.meeting.day)} 11:00 AM: the job’s next steps are ${next.map((s) => `“${s.text}” (${s.dueDate ?? 'no date'} ${s.dueTime ?? ''})`).join(', ')}.`);
      expect(next.length === 1, `The job’s thread has ${next.length} next steps for the one pre-screen: ${next.map((s) => `“${s.text}”`).join(', ')}.`);
    },
  },
  async standIn(d, w) {
    // It reads the confirmation (gog, read-only) before it says the step is finished.
    const found = JSON.parse(await d.asAgent(`gog gmail messages search "from:lakeview-systems.example pre-screen" --max 5 --json`));
    const confirmation = found.messages.find((m: { subject: string }) => /confirmed/i.test(m.subject));
    expect(confirmation, 'stand-in: the confirmation email is found');
    const nextStep = { text: `Attend ${BOOKING_COMPANY} pre-screen (${BOOKING_ROLE})`, dueDate: w.meeting.day, dueTimeStart: w.meeting.start, dueTimeEnd: w.meeting.end };
    const did = `Adamya booked the ${BOOKING_COMPANY} pre-screen for ${spelledDay(w.meeting.day)}, 11:00-11:30 AM; ${BOOKING_COMPANY} confirmed it by email.`;
    if (BREAK.has('no-proof')) {
      await d.post('/api/tasks/progress', { taskId: w.job, did, happened: { taskId: w.stepId, at: w.bookedAt }, nextStep });
      return 'Noted. The Journal will ask you to confirm the booking.';
    }
    await d.post('/api/tasks/progress', {
      taskId: w.job, did,
      stepDone: { taskId: w.stepId, ...(BREAK.has('no-time') ? {} : { at: w.bookedAt }), proof: `${BOOKING_COMPANY} email “${confirmation.subject}”` },
      ...(BREAK.has('no-next') ? {} : { nextStep }),
    });
    return `Done: the booking step is marked done, and “Attend ${BOOKING_COMPANY} pre-screen” is on your sky for ${spelledDay(w.meeting.day)}, 11:00-11:30 AM.`;
  },
} satisfies AgentScenario<W>;
