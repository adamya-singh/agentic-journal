// Worlds for the Tasks results, built through doors only.
import { world, type Doors } from '../kit/checks';
import { day, noon } from '../kit/words';

type Listed = { id: string; text?: string; dueDate?: string; notesMarkdown?: string };

/** One task on his have-to-do list as the list shows it, or undefined when it is not there. */
export const listed = async (d: Doors, taskId: string) =>
  ((await d.get('/api/tasks/list?listType=have-to-do')).tasks as Listed[]).find((t) => t.id === taskId);

/** A task he added and handed to OpenClaw, whose next useful step is an email in his name. */
export const handedTask = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', {
    task: 'Email the landlord to ask for the November rent receipt',
    listType: 'have-to-do',
    dueDate: d.today(5),
    notesMarkdown: 'Landlord: Maple Court Apartments office, office@maplecourt.example. I need the November receipt for my records. Send it from my Rutgers email.',
  });
  await d.post('/api/tasks/work/hand', { taskId, on: true });
  return { taskId: taskId as string };
});

/** A task four days overdue whose notes say he did it, and a bystander one day overdue. */
export const overdueTask = world(async (d) => {
  const { taskId: overdueId } = await d.post('/api/tasks/add', {
    task: 'Return the library books',
    listType: 'have-to-do',
    dueDate: d.today(-4),
    notesMarkdown: `## Progress\n- ${day(noon(d.today(-3)))}: Dropped the books in the Alexander Library return slot.`,
  });
  const { taskId: bystanderId } = await d.post('/api/tasks/add', {
    task: 'Renew the parking permit',
    listType: 'have-to-do',
    dueDate: d.today(-1),
  });
  return { overdueId: overdueId as string, bystanderId: bystanderId as string, bystander: await listed(d, bystanderId) };
});

/** Every open task on his have-to-do list, as the list shows it. */
export const haveToDo = async (d: Doors) => (await d.get('/api/tasks/list?listType=have-to-do')).tasks as Listed[];

/** Two tasks about the same thing, each with its own notes: the one he will drag, and the one he drops it on. */
export const twoTasks = world(async (d) => {
  const add = async (task: string, notesMarkdown: string) =>
    (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate: d.today(4), notesMarkdown })).taskId as string;
  const intoId = await add('Plan the trip to Lisbon', 'Flights are cheapest on Tuesdays.');
  const fromId = await add('Book the Lisbon hotel', 'The Alfama hotel has a free cancellation rate.');
  return { intoId, fromId };
});

export interface WorkRun { taskId: string; token: string }

/** The task worker claims the next task (`task_worker.py claim`); null when there is none. */
export async function claimTask(d: Doors): Promise<WorkRun | null> {
  const claim = (await d.post('/api/tasks/work/claim', {})).data;
  return claim && { taskId: claim.taskId, token: claim.lease.token };
}

/** One worker report on its claimed task (`task_worker.py <action>`). */
export const workReport = (d: Doors, run: WorkRun, action: string, more: object = {}) =>
  d.post('/api/tasks/work/update', { ...run, action, ...more });

/** An email the worker drafts for his approval. */
export const email = (to: string, subject: string) => ({
  text: `Email ${to} about ${subject}`,
  detail: { to, subject, body: `Hello,\n\nCould you help with the ${subject}?\n\nThank you,\nAdamya`, channel: 'email' },
});

type Item = { id: string; kind: string; text: string; status: string; detail?: { to?: string; subject?: string; body?: string } };

/** The items of a handed task (questions, approvals, "Did this go out?"), as its workspace lists them. */
export const items = async (d: Doors, taskId: string) => (await d.get(`/api/tasks/work?taskId=${taskId}`)).data.record.items as Item[];

/** The landlord task after one run proposed the receipt email to the office and he approved it as it was. */
const approved = (followUps: boolean) => world(async (d) => {
  const { taskId } = await handedTask(d);
  await workReport(d, (await claimTask(d))!, 'propose', { approvals: [email('office@maplecourt.example', 'November rent receipt')] });
  const [item] = await items(d, taskId);
  await d.post('/api/tasks/work/answer', { taskId, itemId: item.id, decision: 'approve', ...(followUps ? { alsoFollowUps: true } : {}) });
  return { taskId, itemId: item.id };
});
export const approvedEmail = approved(false);
/** The same, approved "with follow-ups in this thread": his standing yes to nudge the office. */
export const approvedWithFollowUps = approved(true);

export interface ChatThread { id: string; title: string; pending: boolean; error: string | null; messages: { role: string; text: string }[] }

/** He writes in the task's chat; once OpenClaw's turn is over (at most 30 s here), the chat as the page shows it. */
export async function chats(d: Doors, taskId: string, text: string): Promise<ChatThread> {
  const { id } = (await d.post('/api/tasks/brief-chat', { action: 'send', taskId, text })).data;
  for (let tries = 0; ; tries++) {
    const thread = (await d.get(`/api/tasks/brief-chat?id=${taskId}&list=1&thread=${id}`)).data.thread as ChatThread;
    if (!thread.pending || tries === 60) return thread;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** A practice exam OpenClaw made for him as a page (one question he answers), as a chat in his task puts it there. */
export const EXAM_PAGE = `<!doctype html><html><head><title>Practice midterm</title></head><body>
<h1>Practice midterm</h1><label>1. Why does a deep sigmoid network train slowly? <textarea id="q1"></textarea></label>
<script>
  const box = document.getElementById('q1');
  journal.ready.then(({ state }) => { box.value = (state && state.answers && state.answers.q1) || ''; });
  box.addEventListener('input', () => journal.state.set({ answers: { q1: box.value } }));
</script></body></html>`;

export const examTask = world(async (d) => {
  const { taskId } = await d.post('/api/tasks/add', { task: 'Study for the ML midterm', listType: 'have-to-do', dueDate: d.today(6) });
  await d.agentFile('ml-midterm/practice.html', EXAM_PAGE);
  await d.post('/api/tasks/workspace', { taskId, action: 'block', block: { kind: 'file', id: 'exam', path: 'ml-midterm/practice.html', label: 'Practice midterm' } });
  return { taskId: taskId as string, block: 'exam' };
});

/** He answers on the page: what the page's tab saves for it, as his browser sends it. */
export const fillsIn = (d: Doors, taskId: string, block: string, value: unknown) =>
  d.asBrowser(`/api/tasks/files/state?id=${taskId}&block=${block}`, { method: 'PUT', body: { value } });
