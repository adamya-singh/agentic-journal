// The fake Canvas's parity check (results/kit/parity.ts): the scenarios' semester, with one item of every kind a page
// shows, and the address of each captured page kind on the fake.
import type { ParityWorld } from '../../kit/parity';
import { semester } from '../../worlds/canvas';
import { courses } from '../../worlds/omi';
import type { CanvasAssignment, CanvasState } from './index';

const day = (n = 0) => {
  const t = new Date(Date.now() + n * 864e5);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

/** The scenarios' semester, with one item of every kind a page shows. */
export default function canvasWorld(): ParityWorld<CanvasState> {
  const d = { today: day } as never;
  const state = semester(d, courses(d), { ethics: true });
  const stats = state.courses.find((c) => c.id === 900522)!;
  const signals = state.courses.find((c) => c.id === 900417)!;
  const extra: CanvasAssignment[] = [
    { id: 7005204, title: 'Discussion Response 4', group: 'Discussions', due: `${day(2)}T23:59`, points: 10, submissionTypes: 'a text entry box', description: '<p>In two or three sentences, explain where Simpson\'s paradox appears in the admissions data from lecture.</p>' },
    { id: 7005205, title: 'Final Report', group: 'Project', due: `${day(10)}T23:59`, unlockAt: `${day(-3)}T00:00`, lockAt: `${day(10)}T23:59`, points: 100, submissionTypes: 'a text entry box or a file upload', description: '<p>Eight pages at most, with your code.</p>' },
    { id: 7005206, title: 'Weekly Check-in 9', group: 'Homework', due: `${day(1)}T10:00`, points: 5, submissionTypes: 'an external tool', description: '<p>Answer the check-in in the course tool.</p>' },
    { id: 7005207, title: 'Midterm 1', group: 'Exams', due: `${day(-30)}T14:00`, points: 100, submissionTypes: 'on paper', grade: '88', description: '<p>In class, closed book.</p>' },
    { id: 7005208, title: 'Quiz 5', kind: 'quiz', quizId: 1005208, group: 'Quizzes', due: `${day(5)}T10:00`, points: 10, questions: 8, timeLimit: 15, attempts: 1, description: '<p>Eight questions on chapter 6.</p>' },
    { id: 7005209, title: 'Discussion 3: Confounders', kind: 'discussion', topicId: 5005209, group: 'Discussions', due: `${day(3)}T23:59`, points: 5, description: '<p>Name a confounder in a study you read this week.</p>' },
  ];
  stats.assignments.push(...extra);
  stats.pages = [{ slug: 'course-policies', title: 'Course Policies', body: '<p>Late work loses 10% per day. Regrades within a week.</p>', updatedAt: `${day(-20)}T09:00` }];
  stats.modules = [{ id: 6201, name: 'Week 12', items: [{ title: 'Course Policies', type: 'Page', ref: 'course-policies' }, { title: 'Final Report', type: 'Assignment', ref: 7005205 }] }];
  const C = 'https://rutgers.instructure.com';
  const signOut = (s: CanvasState) => { s.signIn = 'netid'; };
  const pages: ParityWorld<CanvasState>['pages'] = {
      dashboard: { url: `${C}/` }, courses: { url: `${C}/courses` }, calendar: { url: `${C}/calendar` }, 'course-home': { url: `${C}/courses/${signals.id}` },
      assignments: { url: `${C}/courses/${signals.id}/assignments` }, 'assignment-text': { url: `${C}/courses/900522/assignments/7005204` },
      'assignment-both': { url: `${C}/courses/900522/assignments/7005205` }, 'assignment-upload': { url: `${C}/courses/900417/assignments/7004411` },
      'assignment-external': { url: `${C}/courses/900522/assignments/7005206` }, 'assignment-paper': { url: `${C}/courses/900522/assignments/7005207` },
      'assignment-locked': { url: `${C}/courses/900522/assignments/7005202` }, quiz: { url: `${C}/courses/900522/quizzes/1005208` },
      quizzes: { url: `${C}/courses/900522/quizzes` }, announcements: { url: `${C}/courses/900417/announcements` },
      announcement: { url: `${C}/courses/900417/discussion_topics/55101` }, discussion: { url: `${C}/courses/900522/discussion_topics/5005209` },
      discussions: { url: `${C}/courses/900522/discussion_topics` }, modules: { url: `${C}/courses/900417/modules` },
      page: { url: `${C}/courses/900522/pages/course-policies` }, pages: { url: `${C}/courses/900522/pages` }, files: { url: `${C}/courses/900417/files` },
      'file-pdf': { url: `${C}/courses/900417/files/81001?wrap=1` }, 'file-other': { url: `${C}/courses/900417/files/81003?wrap=1` },
      syllabus: { url: `${C}/courses/900417/assignments/syllabus` }, grades: { url: `${C}/courses/900417/grades` }, 'not-found': { url: `${C}/courses/900417/assignments/99999999` },
      landing: { url: 'https://canvas.rutgers.edu/', prepare: signOut }, cas: { url: `${C}/login/saml`, prepare: signOut },
  };
  // The assignment and file pages of every sort share one template each.
  for (const [kind, page] of Object.entries(pages)) if (/^(assignment|file)-/.test(kind)) page.template = kind.split('-')[0];
  return { state, pages };
}
