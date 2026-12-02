import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, ProjectInputSchema, projectContext, projectId, projectOfTask, projectProblems, type ProjectTasks, type TaskProject } from '../src/lib/task-project';
import { briefContext } from '../src/lib/task-chat';
import type { TaskBrief } from '../src/lib/task-brief';

// Dec 2 2026, 10 AM in New York.
const NOW = Date.parse('2026-12-02T15:00:00Z');

const graduation: TaskProject = {
  id: 'graduate-january-2027', name: 'Graduate January 2027', createdAt: '2026-12-02T15:00:00Z', updatedAt: '2026-12-02T15:00:00Z',
  stops: [
    { label: 'SAS Review', date: '2026-11-05' },
    { label: 'Diploma App', taskId: 'diploma' },
    { label: 'Fall Finals', date: '2026-12-22' },
    { label: 'Conferral', date: '2027-01-18' },
    { label: 'Regalia', taskId: 'regalia' },
    { label: 'Mailing', when: 'Mar 2027' },
    { label: 'Tickets', taskId: 'tickets' },
  ],
};
const tasks: ProjectTasks = {
  open: { diploma: { text: 'Submit Online Diploma Application', dueDate: '2027-01-15' }, regalia: { text: 'Order regalia', dueDate: '2027-02-28' }, tickets: { text: 'Claim tickets' } },
  done: {},
};

test('a timeline ticks the dates that have passed and is at the first stop not done', () => {
  const line = buildTimeline(graduation, tasks, 'regalia', NOW);
  assert.deepEqual(line.stops.map((s) => [s.label, s.note, s.state]), [
    ['SAS Review', 'Nov 5', 'did'],
    ['Diploma App', 'due Jan 15', 'now'],
    ['Fall Finals', 'Dec 22', ''],
    ['Conferral', 'Jan 18', ''],
    ['Regalia', 'due Feb 28', ''],
    ['Mailing', 'Mar 2027', ''],
    ['Tickets', '', ''],
  ]);
  assert.equal(line.done, 1);
  assert.deepEqual(line.stops.filter((s) => s.here).map((s) => s.key), ['regalia']);
  // An open task can be opened from its stop; a date cannot.
  assert.deepEqual(line.stops.map((s) => s.taskId ?? null), [null, 'diploma', null, null, 'regalia', null, 'tickets']);
});

test('a stop that is a task turns green when that task is done, in every task of the project', () => {
  const after: ProjectTasks = { open: { regalia: tasks.open.regalia, tickets: tasks.open.tickets }, done: { diploma: { completedAt: '2026-12-02T14:40:00Z' } } };
  for (const forTask of ['regalia', 'tickets']) {
    const line = buildTimeline(graduation, after, forTask, NOW);
    const diploma = line.stops.find((s) => s.key === 'diploma')!;
    assert.deepEqual([diploma.state, diploma.note, diploma.taskId], ['did', 'done Dec 2', undefined]);
    // The project is now at the next stop that is not done, a date here.
    assert.equal(line.stops.find((s) => s.state === 'now')?.label, 'Fall Finals');
    assert.equal(line.done, 2);
  }
});

test('a task that only waits says on whom; a task that was let go leaves the timeline', () => {
  const waiting = buildTimeline(graduation, { ...tasks, waiting: { diploma: 'Rutgers Registrar for January 2027 degree conferral' } }, 'diploma', NOW);
  assert.equal(waiting.stops[1].note, 'waiting on Rutgers Registrar');
  assert.equal(waiting.stops[1].state, 'now');
  const gone = buildTimeline(graduation, { open: { diploma: tasks.open.diploma, regalia: tasks.open.regalia }, done: {} }, 'diploma', NOW);
  assert.deepEqual(gone.stops.map((s) => s.label), ['SAS Review', 'Diploma App', 'Fall Finals', 'Conferral', 'Regalia', 'Mailing']);
});

test('a date with no task is done when marked, or once its day is over, not on the day itself', () => {
  const project: TaskProject = { ...graduation, stops: [{ label: 'Today', date: '2026-12-02' }, { label: 'Marked', when: 'someday', done: true }, { label: 'Task', taskId: 'diploma' }] };
  assert.deepEqual(buildTimeline(project, tasks, null, NOW).stops.map((s) => s.state), ['now', 'did', '']);
});

test('a far date carries its year', () => {
  const project: TaskProject = { ...graduation, stops: [{ label: 'Diploma App', taskId: 'diploma' }, { label: 'Reunion', date: '2028-05-10' }] };
  assert.equal(buildTimeline(project, tasks, null, NOW).stops[1].note, 'May 10, 2028');
});

test('a project is refused with words that say what to fix', () => {
  const known = (id: string) => id in tasks.open;
  const input = (stops: TaskProject['stops']) => ({ name: 'Graduate', stops });
  assert.deepEqual(projectProblems(input(graduation.stops), 'graduate', [], known), []);
  assert.match(projectProblems(input([{ label: 'A', date: '2027-01-01' }, { label: 'B', date: '2027-02-01' }]), 'x', [], known)[0], /at least one stop that is a task/);
  assert.match(projectProblems(input([{ label: 'A', taskId: 'diploma' }, { label: 'B', taskId: 'diploma' }]), 'x', [], known)[0], /one stop only: diploma/);
  assert.match(projectProblems(input([{ label: 'A', taskId: 'nope' }, { label: 'B', taskId: 'diploma' }]), 'x', [], known)[0], /No journal task has the id nope/);
  // A task is in one project; replacing the same project is not a clash.
  assert.match(projectProblems(input([{ label: 'A', taskId: 'regalia' }, { label: 'B', date: '2027-02-01' }]), 'other', [graduation], known)[0], /Already in the project "Graduate January 2027"/);
  assert.deepEqual(projectProblems(input(graduation.stops), graduation.id, [graduation], known), []);
});

test('what OpenClaw sends is checked: two stops at least, short labels, real days', () => {
  assert.equal(ProjectInputSchema.safeParse({ name: 'Graduate', stops: [{ label: 'Only one', taskId: 'a' }] }).success, false);
  assert.equal(ProjectInputSchema.safeParse({ name: 'Graduate', stops: [{ label: 'x'.repeat(29) }, { label: 'B' }] }).success, false);
  assert.equal(ProjectInputSchema.safeParse({ name: 'Graduate', stops: [{ label: 'A', date: 'Jan 18' }, { label: 'B' }] }).success, false);
  assert.equal(ProjectInputSchema.safeParse({ name: 'Graduate', stops: [{ label: ' A ', date: '2027-01-18' }, { label: 'B', taskId: 'a' }] }).success, true);
});

test('an id comes from the name, and a task leads to its project', () => {
  assert.equal(projectId('Graduate, January 2027!'), 'graduate-january-2027');
  assert.equal(projectId('…'), 'project');
  assert.equal(projectOfTask([graduation], 'tickets')?.id, 'graduate-january-2027');
  assert.equal(projectOfTask([graduation], 'elsewhere'), null);
});

test('a chat about a task of a project is told the project, with each stop and which is this task', () => {
  const line = buildTimeline(graduation, tasks, 'regalia', NOW);
  const lines = projectContext(line);
  assert.match(lines[0], /^Project: Graduate January 2027 \(project id: graduate-january-2027\)/);
  assert.ok(lines.includes('- [x] SAS Review · Nov 5 (no task)'));
  assert.ok(lines.includes('- [ ] Regalia · due Feb 28 (task regalia, this task)'));
  const brief = { id: 'regalia', listType: 'have-to-do', kind: 'task', title: 'Order regalia', group: 'Life', course: null, when: { day: 'Feb 28', left: null, implied: false, where: null }, stakes: null, next: null, facts: [], steps: [], flags: [], links: [], related: [], notesMarkdown: null, project: line } as unknown as TaskBrief;
  assert.match(briefContext(brief), /Project: Graduate January 2027/);
  assert.doesNotMatch(briefContext({ ...brief, project: undefined }), /Project:/);
});
