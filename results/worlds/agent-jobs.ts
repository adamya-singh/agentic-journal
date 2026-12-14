// Worlds for the Jobs agent scenarios, built through doors only.
import { world, type Doors } from '../kit/checks';
import { appliedJobWithOa, BOOKING_COMPANY, bookingStep, newYork } from './jobs';
import { everydayMail, inbox } from './jobsites';

/** A workspace as its page shows it: its Work tab's blocks and its web tabs. */
export const workspaceOf = async (d: Doors, taskId: string) => {
  const { work, tabs } = (await d.get(`/api/tasks/workspace?id=${taskId}`)).data;
  return JSON.stringify({ work, tabs });
};

/** A job he applied to whose employer sent an online assessment: the job's thread, and its OA step, with both workspaces as they are. */
export const jobWithOaStep = world(async (d) => {
  const { jobId, taskId } = await appliedJobWithOa(d);
  const job = `job-${jobId}`;
  return { job, step: taskId, jobBefore: await workspaceOf(d, job), stepBefore: await workspaceOf(d, taskId) };
});

/** A day as he and the employer write it: "Monday, December 14". */
export const spelledDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/**
 * Lakeview Systems invited him to a pre-screen two days ago, so the job's thread has "Schedule Lakeview Systems
 * pre-screen (…)", due yesterday. He booked it yesterday at 7:31 PM New York for tomorrow 11:00-11:30 AM, and the
 * employer's confirmation, stating that time, is in his inbox (unread; the email pass has not run since).
 */
export const bookedPrescreen = world(async (d) => {
  const w = await bookingStep(2)(d);
  const meeting = { day: d.today(1), start: '11:00', end: '11:30' };
  const bookedAt = newYork(d.today(-1), '19:31');
  const confirmation = {
    id: 'lv-confirm-1', threadId: 'lv-thread-1', from: 'Lakeview Systems Recruiting <recruiting@lakeview-systems.example>',
    subject: `Confirmed: your ${BOOKING_COMPANY} pre-screen`, date: new Date(Date.parse(bookedAt) + 60_000).toISOString(),
    body: [
      'Hi Adamya,',
      '',
      `Thanks for picking a time. Your 30-minute pre-screen with ${BOOKING_COMPANY} is confirmed for ${spelledDay(meeting.day)}, 11:00 - 11:30 AM Eastern Time.`,
      'It is a video call with Jordan Ellis from our recruiting team; the link is in the calendar invite we sent with this email.',
      '',
      'If you need to move it, reply to this email at least a day ahead.',
      '',
      'Best,',
      `Jordan Ellis, Recruiting, ${BOOKING_COMPANY}`,
    ].join('\n'),
  };
  const invite = {
    id: 'lv-invite-1', threadId: 'lv-thread-1', from: confirmation.from, subject: `${BOOKING_COMPANY}: pick a time for your pre-screen`,
    date: new Date(newYork(d.today(-2), '10:00')).toISOString(), labels: ['INBOX'],
    body: `Hi Adamya,\n\nThanks for applying to ${BOOKING_COMPANY}. We would like to set up a 30-minute pre-screen. Please pick a time on our scheduling page in the next day or two.\n\nBest,\nJordan Ellis`,
  };
  await inbox(d, [...everydayMail(d).messages, invite, confirmation]);
  return { ...w, meeting, bookedAt };
});
