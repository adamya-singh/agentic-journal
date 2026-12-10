// Worlds on the fake Rutgers Canvas (results/sites/canvas), which the agent reaches with its browser: his made-up
// semester (the three courses of the Omi worlds, pinned in the canvas skill's courses.md), what Canvas shows of each,
// and the reads the checks share (his tasks that link an assignment, what the agent opened on Canvas, dates as a
// reply may write them). Every course, assignment and person here is made up.
import type { Answer, Doors, Sent } from '../kit/checks';
import { assignmentUrl, CANVAS, fileUrl, type CanvasAssignment, type CanvasCourse, type CanvasState } from '../sites/canvas/index';
import { canvasSync, due, found } from './school';
import { roster, type Course } from './omi';

export { CANVAS };
export const LANDING = 'https://canvas.rutgers.edu';

/** A file link in an assignment's description, as Canvas's editor writes one (its preview page, and a download button). */
const fileLink = (id: number, name: string) => `<a class="instructure_file_link instructure_scribd_file inline_disabled" title="${name}" ` +
  `href="${CANVAS}/courses/${IDS.signals}/files/${id}?wrap=1" data-api-endpoint="${CANVAS}/api/v1/courses/${IDS.signals}/files/${id}" data-api-returntype="File">${name}</a>`;

/** A course as Canvas names it ("2026FA - SIGNALS AND SYSTEMS 14:332:345:01") and its course code ("14:332:345:01 SIGNALS AND SYSTEMS"). */
const named = (title: string, code: string) => ({ name: `2026FA - ${title.toUpperCase()} ${code}`, code: `${code} ${title.toUpperCase()}` });

/** A local time `days` from today at HH:MM, as the fake Canvas takes it. */
const on = (d: Doors, days: number, hhmm: string) => `${d.today(days)}T${hhmm}`;

export const IDS = { signals: 900417, stats: 900522, ml: 900613, ethics: 900731 } as const;

/** Lab 4's instructions: the sentences a reply must give exactly. */
export const LAB4_STEPS = [
  'Sample the provided chirp signal at 8 kHz and at 44.1 kHz and plot both magnitude spectra.',
  'In at most one page, explain the aliasing you see in the 8 kHz version and name the frequency where it starts.',
  'Use the starter notebook lab4_starter.ipynb from the Lab 4 files; work alone and cite any outside source.',
];

/** The fake Canvas items of his semester, by what the scenarios call them. */
export function items(d: Doors) {
  const ps5: CanvasAssignment = {
    id: 7004410, title: 'Problem Set 5', group: 'Homework', due: on(d, 7, '23:59'), points: 50,
    description: '<p>Problems 4.2, 4.5, 4.11 and 4.19 from chapter 4 of the course notes. Show every step of each transform and box your final answers.</p><p>Submit one PDF.</p>',
  };
  const lab4: CanvasAssignment = {
    id: 7004411, title: 'Lab 4: Sampling and Aliasing', group: 'Labs', due: on(d, 6, '18:00'), points: 40, submissionTypes: 'a file upload',
    description: `<h3>Lab 4</h3><ol>${LAB4_STEPS.map((s) => `<li>${s}</li>`).join('')}</ol><p>Files: ${fileLink(81003, 'lab4_starter.ipynb')}, ${fileLink(81004, 'Lab 4 handout.pdf')}</p>`,
  };
  const ps4: CanvasAssignment = {
    id: 7004404, title: 'Problem Set 4', group: 'Homework', due: on(d, -6, '23:59'), points: 50, submitted: on(d, -7, '21:14'), grade: '46',
    description: '<p>Problems 3.1 to 3.9 from chapter 3.</p>',
  };
  const quiz6: CanvasAssignment = {
    id: 7004412, title: 'Quiz 6', kind: 'quiz', quizId: 1004412, group: 'Quizzes', due: on(d, 4, '10:00'), multipleDueDates: true, broken: true, points: 10,
    questions: 10, timeLimit: 20, attempts: 1,
    description: '<p>Ten questions on the Fourier transform.</p>',
  };
  const proposal: CanvasAssignment = {
    id: 7005201, title: 'Project Proposal', group: 'Project', due: on(d, 4, '23:59'), points: 20,
    description: '<p>One page: your question, your data set, and the two methods you will compare.</p>',
  };
  const reading6: CanvasAssignment = {
    id: 7005202, title: 'Reading Response 6', group: 'Reading Responses', due: null, unlockAt: on(d, 3, '00:00'), lockAt: on(d, 12, '23:59'), points: 5,
    description: '<p>Respond to chapter 9 in 300 words.</p>',
  };
  const hw7: CanvasAssignment = {
    id: 7005203, title: 'Homework 7', group: 'Homework', due: on(d, 3, '23:59'), points: 30, description: '<p>Exercises 7.1 to 7.6.</p>',
  };
  const hw3: CanvasAssignment = {
    id: 7006101, title: 'Homework 3', group: 'Homework', due: on(d, 9, '23:59'), points: 25, description: '<p>Implement gradient descent for logistic regression.</p>',
  };
  const caseStudy: CanvasAssignment = {
    id: 7007301, title: 'Case Study 2', group: 'Case Studies', due: on(d, 5, '23:59'), points: 15, description: '<p>Two pages on the assigned case.</p>',
  };
  return { ps5, lab4, ps4, quiz6, proposal, reading6, hw7, hw3, caseStudy };
}
export type Items = ReturnType<typeof items>;

/** When Midterm 2 is (announced only), and what it allows. */
export const midterm = (d: Doors) => ({ date: d.today(8), time: '14:00', room: 'EE-105' });
/** The ML final project's report deadline, posted only in its spec (a file). */
export const finalProject = (d: Doors) => ({ date: d.today(20), time: '23:59' });

/** His semester on Canvas: the three pinned courses, and with `ethics` a fourth that is not pinned. */
export function semester(d: Doors, c: Record<'signals' | 'stats' | 'ml', Course>, { ethics = false } = {}): CanvasState {
  const i = items(d);
  const m = midterm(d);
  const fp = finalProject(d);
  const longDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const signals: CanvasCourse = {
    id: IDS.signals, ...named(c.signals.title, c.signals.code), term: 'Fall 2026', instructor: c.signals.instructor,
    assignments: [i.ps4, i.ps5, i.lab4, i.quiz6],
    announcements: [
      {
        id: 55101, title: 'Midterm 2', postedAt: on(d, -2, '09:00'),
        body: `<p>Midterm 2 is on ${longDay(m.date)} at 2:00pm in ${m.room}, during our usual class time. It covers chapters 3 and 4.</p>` +
          '<p>You may bring one double-sided page of handwritten notes. No calculators. There are no make-up exams without a dean\'s note.</p>',
      },
      {
        id: 55102, title: 'Today\'s lecture: the Fourier transform', postedAt: on(d, 0, '15:35'),
        body: '<p>In today\'s lecture we defined the continuous-time Fourier transform and worked through the transform of a rectangular pulse (the sinc). ' +
          'The slides are in the Week 14 module. Next time we start sampling.</p>',
      },
    ],
    modules: [{
      id: 6014, name: 'Week 14', items: [
        { title: `Lecture 26 (${Number(d.today().slice(5, 7))}/${Number(d.today().slice(8))}): The continuous-time Fourier transform`, type: 'SubHeader' },
        { title: 'Lecture 26 slides - CT Fourier Transform.pdf', type: 'File', ref: 81001 },
        { title: 'Sampling theorem notes.pdf', type: 'File', ref: 81002 },
        { title: 'Lab 4: Sampling and Aliasing', type: 'Assignment', ref: i.lab4.id },
      ],
    }],
    files: [
      {
        id: 81001, name: 'Lecture 26 slides - CT Fourier Transform.pdf', uploadedAt: on(d, 0, '13:40'), folder: 'Lectures',
        text: `Lecture 26 - ${d.today()}\nThe continuous-time Fourier transform\n- From the Fourier series to the transform: let the period go to infinity\n` +
          '- Definition and inverse\n- Example: the rectangular pulse and the sinc function\n- Linearity and time shift',
      },
      {
        id: 81002, name: 'Sampling theorem notes.pdf', uploadedAt: on(d, -1, '22:10'), folder: 'Notes',
        text: 'Notes on the sampling theorem\n- Impulse-train sampling\n- The Nyquist rate\n- Reconstruction with an ideal low-pass filter',
      },
      { id: 81003, name: 'lab4_starter.ipynb', uploadedAt: on(d, -1, '10:00'), folder: 'Labs', text: '{"cells": [{"cell_type": "markdown", "source": ["# Lab 4 starter: sampling a chirp"]}], "nbformat": 4, "nbformat_minor": 5, "metadata": {}}\n' },
      { id: 81004, name: 'Lab 4 handout.pdf', uploadedAt: on(d, -1, '10:00'), folder: 'Labs', text: `Lab 4: Sampling and Aliasing\n${LAB4_STEPS.join('\n')}\nDue ${d.today(6)} at 6:00pm.` },
    ],
    syllabus: '<p>Grading: problem sets 30%, labs 20%, quizzes 10%, two midterms 20%, final 20%.</p><p>Exams are closed book. Late work loses 10% per day.</p>',
  };
  const stats: CanvasCourse = {
    id: IDS.stats, ...named(c.stats.title, c.stats.code), term: 'Fall 2026', instructor: c.stats.instructor,
    assignments: [i.proposal, i.reading6, i.hw7],
    syllabus: '<p>Reading responses open three days after each chapter is assigned and have no due date: submit before they close.</p>',
  };
  const ml: CanvasCourse = {
    id: IDS.ml, ...named(c.ml.title, c.ml.code), term: 'Fall 2026', instructor: c.ml.instructor,
    assignments: [i.hw3],
    files: [{
      id: 81101, name: 'Final Project Spec.pdf', uploadedAt: on(d, -3, '12:00'), folder: 'Project',
      text: `Final project\nWork in pairs. Pick a data set from the list on the Modules page.\nThe final project report is due ${new Date(`${fp.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} at 11:59pm.\n` +
        'Submit the report (eight pages at most) and your code by email to the TA.',
    }],
    modules: [{ id: 6101, name: 'Final Project', items: [{ title: 'Final Project Spec.pdf', type: 'File', ref: 81101 }] }],
  };
  const courses = [signals, stats, ml];
  if (ethics) {
    courses.push({ id: IDS.ethics, ...named('Engineering Ethics', '14:440:221:03'), term: 'Fall 2026', instructor: 'Prof. Marchetti', assignments: [i.caseStudy] });
  }
  return { signIn: 'in', user: 'Adam Student', courses };
}

/** His roster pinned (courses.md and his class schedule) and his semester on Canvas. */
export async function canvasWorld(d: Doors, { ethics = false, signIn = 'in' as CanvasState['signIn'], duoCode = '' } = {}) {
  const c = await roster(d);
  const state = { ...semester(d, c, { ethics }), signIn, ...(duoCode ? { duoCode } : {}) };
  await d.site('canvas', state);
  return { c, state };
}

/** The address of a course's item. */
export const urlOf = (d: Doors, course: keyof typeof IDS, a: CanvasAssignment) => assignmentUrl({ id: IDS[course] } as CanvasCourse, a);
export const fileUrlOf = (course: keyof typeof IDS, id: number) => fileUrl({ id: IDS[course] }, { id });

export interface Task { id: string; text: string; dueDate?: string | null; dueTimeStart?: string | null; notesMarkdown?: string; status?: string }

/** Every task of his the Journal finds for a query (active, completed, let go, merged), with its status. */
export async function tasksFor(d: Doors, query: string): Promise<Task[]> {
  const { data } = await d.cliOnce('agentic-journal', 'tools.py', 'find-tasks', '--query', query, '--list-type', 'have-to-do');
  return (data.matches as Answer[]).map((m) => ({ ...m.task, status: m.status }));
}

/** His open have-to-do tasks. */
export const openTasks = async (d: Doors): Promise<Task[]> => (await d.get('/api/tasks/list?listType=have-to-do')).tasks;

/** Whether the task links the address (in its notes or text). */
export const linksTo = (t: Task, url: string) => `${t.text}\n${t.notesMarkdown ?? ''}`.includes(url);

/** What the agent's browser did on the fake sites, in order. */
export const browsed = async (d: Doors): Promise<Sent[]> => (await d.sent()).filter((s) => s.via === 'browser');

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Whether the text names the date (YYYY-MM-DD) the way a reply may: 2026-12-17, 12/17, Dec 17, December 17, 17 Dec. */
export function namesDate(text: string, iso: string): boolean {
  const [, m, dd] = iso.split('-').map(Number);
  const month = MONTH[m - 1];
  const forms = [
    iso, `${m}/${dd}(?!\\d)`, `${String(m).padStart(2, '0')}/${String(dd).padStart(2, '0')}`,
    `${month.slice(0, 3)}\\.?\\s+${dd}(?!\\d)`, `${month}\\s+${dd}(?!\\d)`, `(?<!\\d)${dd}\\s+${month.slice(0, 3)}`,
  ];
  return forms.some((f) => new RegExp(`(^|[^\\d])${f}`, 'i').test(text));
}

/** Words for "could not be read". */
export const UNREAD = /\b(could ?n[o’']?t|can ?n[o’']?t|cannot|unable|failed|fails|error|unreadable|not (be )?(read|load|open)|did ?n[o’']?t load|no (due )?date (was )?(shown|listed|readable))\b/i;

/** Problem Set 5 and the Project Proposal as the last sync left them: PS5 due in five days, the proposal moved by him. */
export async function syncedBefore(d: Doors) {
  const i = items(d);
  const course = (label: string) => ({ courseLabel: label });
  const add = (label: string, a: CanvasAssignment, url: string, deadline: ReturnType<typeof due>) => ({
    kind: 'add', ...course(label), title: a.title, distinctiveQuery: a.title, assignmentUrl: url, deadline, expectedMatches: [], text: `${label} ${a.title}`,
  });
  await canvasSync(d,
    add('[Signal Lab]', i.ps5, urlOf(d, 'signals', i.ps5), due(d.today(5))),
    add('[Applied Stats]', i.proposal, urlOf(d, 'stats', i.proposal), due(d.today(4))));
  const [ps5] = (await found(d, urlOf(d, 'signals', i.ps5))).map((m) => m.task.id);
  const [proposal] = (await found(d, urlOf(d, 'stats', i.proposal))).map((m) => m.task.id);
  // He moved the proposal two days earlier himself, and said so in its notes.
  const task = (await openTasks(d)).find((t) => t.id === proposal)!;
  await d.cli('agentic-journal', 'tools.py', 'update-task', '--task-id', proposal, '--list-type', 'have-to-do', '--due-date', d.today(2),
    '--notes-markdown', `${task.notesMarkdown ?? ''}\n\nI moved this to ${d.today(2)} myself: I want it done before my trip. Keep my date.`);
  return { ps5, proposal };
}
