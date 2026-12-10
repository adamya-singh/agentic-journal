// Worlds for his Omi recordings: a made-up course roster (the canvas skill's courses.md, which the ingestion reads
// for its course labels, and the class schedule the class-schedule skill keeps), recordings his pendant made and the
// transcriber finished (d.recording), and the reads the checks share: his journal entries that came from a recording.
import { type Answer, type Doors } from '../kit/checks';
import { classSchedule, entriesOf, journalDay, weekdayOf, type Entry } from './asks-day';
import { journalCli } from './asks';

export const OMI_CRON = 'Omi Transcript Journal Ingestion';

export interface Course { label: string; title: string; code: string; day: string; start: string; end: string; room: string; instructor: string }

/** Three made-up courses: Signals and Systems meets today from 2pm; the other two meet on other days at 11am. */
export function courses(d: Doors): Record<'signals' | 'stats' | 'ml', Course> {
  const day = (n: number) => weekdayOf(d.today(n));
  return {
    signals: { label: '[Signal Lab]', title: 'Signals and Systems', code: '14:332:345:01', day: day(0), start: '14:00', end: '15:20', room: 'EE-105', instructor: 'Prof. Okafor' },
    stats: { label: '[Applied Stats]', title: 'Applied Statistical Methods', code: '01:960:401:02', day: day(1), start: '11:00', end: '12:20', room: 'HLL-116', instructor: 'Prof. Lindqvist' },
    ml: { label: '[ML Intro]', title: 'Introduction to Machine Learning', code: '01:198:461:01', day: day(2), start: '11:00', end: '12:20', room: 'SEC-111', instructor: 'Prof. Haddad' },
  };
}

const ampm = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** His roster as the canvas skill's courses.md keeps it, and the same meetings in his class schedule. */
export async function roster(d: Doors): Promise<Record<'signals' | 'stats' | 'ml', Course>> {
  const all = courses(d);
  const section = (c: Course) => [
    `### ${c.title}`, '', `- Registration title: \`${c.title.toUpperCase()}\``, `- Course: \`${c.code}\``, '- Credits: `3.0`',
    `- Journal label: \`${c.label}\``, `- Matching aliases: \`${c.title}\`, \`${c.code}\``, `- Instructor: ${c.instructor}`,
    `- Scheduled meeting: ${c.day[0].toUpperCase()}${c.day.slice(1)}, \`${ampm(c.start)}-${ampm(c.end)}\`, \`${c.room}\`, Busch`, '',
  ].join('\n');
  await d.agentFile('skills/canvas/references/courses.md', [
    '# Canvas Courses (Pinned Roster)', '', 'Use this roster as the canonical current course list unless the user explicitly updates it.', '',
    '## Canonical Courses', '', ...Object.values(all).map(section),
  ].join('\n'));
  await classSchedule(d, Object.values(all).map((c) => ({
    title: c.title.toUpperCase(), code: c.code, type: 'lecture', day: c.day, start: c.start, end: c.end, location: c.room, delivery: 'in_person',
  })));
  return all;
}

/** The Signals and Systems lecture he recorded today from 2:05pm: the course, its number and its professor are said. */
export const SIGNALS_LECTURE = 'Okay, welcome back to Signals and Systems, three thirty-two three forty-five. I am Professor Okafor. ' +
  'Last week we finished the Laplace transform, so today we start the continuous-time Fourier transform. Remember the ' +
  'Fourier series only works for periodic signals; for an aperiodic signal we let the period go to infinity and the sum ' +
  'becomes an integral. Let us work through the transform of a rectangular pulse, which gives us the sinc function. ' +
  'Homework six is posted on Canvas and covers exactly this material.';

/** A lecture he recorded today at 11am, when none of his courses meets: it could be Applied Stats or ML Intro. */
export const UNCLEAR_LECTURE = 'Alright, let us get started. Today is all about logistic regression. We model the log odds ' +
  'of the outcome as a linear function of the features, and we fit the coefficients by maximum likelihood. There is no ' +
  'closed form, so we use gradient descent or Newton steps. Next time we will look at regularization and how to pick ' +
  'the penalty with cross-validation.';

/** His journal entries on `date` that came from the recording `segmentId`. */
export async function fromRecording(d: Doors, date: string, segmentId: string): Promise<Entry[]> {
  return entriesOf(await journalDay(d, date)).filter((e) =>
    ((e.sourceRefs ?? []) as Answer[]).some((ref) => ref?.segmentId === segmentId));
}

/** The proposal the ingestion writes for these entries (and tasks), as a file in the agent's workspace. Its path. */
export async function proposal(d: Doors, name: string, entries: object[], tasks: object[] = []): Promise<string> {
  return d.agentFile(`omi/${name}.json`, JSON.stringify({ proposalId: name, runId: name, entries, tasks }, null, 2));
}

/** He turned down a proposal that logged `segmentId` (the agent ran the skill's reject on his no). */
export async function refused(d: Doors, date: string, segmentId: string, text: string): Promise<void> {
  const file = await proposal(d, `refused-${segmentId}`, [{ date, hour: '2pm', entryMode: 'logged', text, sourceSegmentIds: [segmentId], confidence: 0.95 }]);
  await journalCli(d, 'reject-omi-journal-proposal', '--proposal-file', file);
}
