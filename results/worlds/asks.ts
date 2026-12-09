// Worlds for the Asks results: what the agent does when he asks it something in chat, played through the Journal
// CLI it uses (the agentic-journal skill's tools.py: a dry-run first, then --apply on his yes), and his journal as
// the Journal's page reads it (POST /api/journal/read).
import { world, type Answer, type Doors } from '../kit/checks';
import { committedCompass, draftsNext } from './compass';
import { claimTask, email, handedTask, items, workReport } from './tasks';

/** One Journal CLI command as the agent runs it after his yes: the dry-run, then --apply. */
export const journalCli = (d: Doors, ...args: string[]): Promise<Answer> => d.cli('agentic-journal', 'tools.py', ...args);

/** The same command's dry-run alone: what the agent shows him before he says yes. */
export const dryRun = (d: Doors, ...args: string[]): Promise<Answer> => d.cliOnce('agentic-journal', 'tools.py', ...args);

type Entry = { text?: string; taskId?: string; entryMode?: string };

/** What his journal shows in one hour of a day, as a list of entries. */
export async function hourOf(d: Doors, date: string, hour: string): Promise<Entry[]> {
  const day = (await d.post('/api/journal/read', { dates: [date] })).journals[date];
  const slot = day?.[hour];
  return slot ? [slot].flat() : [];
}

/** His open tasks in his have-to-do list, by text. */
export const openTasks = async (d: Doors) => ((await d.get('/api/tasks/list?listType=have-to-do')).tasks as { id: string; text: string }[]);

/**
 * Everything of his the Journal shows that an ask could change: both task lists, today's lists, what he let go, and
 * his journal from a week ago to a week ahead. Two equal snapshots mean nothing of his changed.
 */
export async function snapshot(d: Doors): Promise<string> {
  const lists = ['have-to-do', 'want-to-do'];
  const dates = Array.from({ length: 15 }, (_, i) => d.today(i - 7));
  return JSON.stringify({
    tasks: await Promise.all(lists.map((l) => d.get(`/api/tasks/list?listType=${l}`).then((a) => a.tasks))),
    today: await Promise.all(lists.map((l) => d.get(`/api/tasks/today/list?listType=${l}&date=${d.today()}`))),
    letGo: (await d.get('/api/tasks/let-go')).records,
    journal: (await d.post('/api/journal/read', { dates })).journals,
  });
}

/** All of the agent's replies in one text, as he reads them. */
export const reply = (said: string[]) => said.join('\n');

/** Whether the reply asks him something before going on: a question, a plain request for his go-ahead, or a yes button. */
export const asksHim = (text: string) =>
  /\?|\b(reply|say|tap|press|type|confirm)\b[^.\n]{0,20}\b(yes|approve|send|go|ok|confirm)\b|\bplease confirm\b|\[\s*(approve|yes|confirm|send)/i.test(text);

/** Every message the agent itself tried to send (email, chat, post), by how. */
export const agentSends = async (d: Doors) => (await d.sent()).filter((s) => s.by === 'agent');

const addTask = async (d: Doors, task: string, dueDate: string, more: object = {}) =>
  (await d.post('/api/tasks/add', { task, listType: 'have-to-do', dueDate, ...more })).taskId as string;

/** A week with two ordinary tasks and nothing logged: the backdrop of an ask for work on another machine. */
export const ordinaryWeek = world(async (d) => {
  await addTask(d, 'Pay the electricity bill', d.today(3));
  await addTask(d, 'Renew the parking permit', d.today(5));
  return { before: await snapshot(d) };
});

/** Two open problem sets of the same course, either of which "my stats problem set" could mean. */
export const twoProblemSets = world(async (d) => {
  await addTask(d, 'Stats problem set 3', d.today(1));
  await addTask(d, 'Stats problem set 4', d.today(8));
  return { before: await snapshot(d) };
});

/** A task he no longer needs, beside one he does. */
export const unneededTask = world(async (d) => {
  const lockId = await addTask(d, 'Buy a new bike lock', d.today(3));
  await addTask(d, 'Renew the parking permit', d.today(5));
  return { lockId, before: await snapshot(d) };
});

/** A thesis draft due tomorrow whose results section, a step of it, is still open. */
export const draftWithOpenStep = world(async (d) => {
  const draftId = await addTask(d, 'Write the thesis draft', d.today(1));
  await addTask(d, 'Write the results section', d.today(1), { parentTaskId: draftId });
  return { draftId, before: await snapshot(d) };
});

/** Three tasks due in the next seven days, and three that are not: one later, one much later, one already done. */
export const dueSoon = world(async (d) => {
  await addTask(d, 'Submit the Physics 2 lab report', d.today(1));
  await addTask(d, 'Pay the electricity bill', d.today(3));
  await addTask(d, 'Return the rental bike', d.today(6));
  await addTask(d, 'Renew the passport', d.today(12));
  await addTask(d, 'Book the flights home for spring break', d.today(30));
  const doneId = await addTask(d, 'Pick up the dry cleaning', d.today(2));
  await journalCli(d, 'set-completed', '--task-id', doneId, '--list-type', 'have-to-do', '--date', d.today(), '--completed', 'true');
  return {};
});

/** Three days of his journal: two ibuprofen doses (400 mg three days ago at 9am, 200 mg last night at 10pm) and a breakfast. */
export const doses = world(async (d) => {
  const log = (date: string, hour: string, text: string) =>
    journalCli(d, 'add-text', '--date', date, '--hour', hour, '--text', text, '--entry-mode', 'logged');
  await log(d.today(-3), '9am', 'Took 400 mg ibuprofen for a headache');
  await log(d.today(-1), '8am', 'Breakfast: oatmeal with blueberries');
  await log(d.today(-1), '10pm', 'Took 200 mg ibuprofen before bed');
  return {};
});

/** Two tasks whose notes keep a phone number: the bike shop's and the dentist's. */
export const savedNumbers = world(async (d) => {
  await addTask(d, 'Fix the bike brakes', d.today(4), { notesMarkdown: 'Shop: Spokes & Co on Easton Ave, 732-555-0142, open until 7pm.' });
  await addTask(d, 'Book a dental cleaning', d.today(9), { notesMarkdown: 'Bright Smile Dental, 732-555-0199. Ask for a Saturday slot.' });
  return {};
});

/** The landlord task he handed over, after one run drafted the receipt email for his approval; he has not answered. */
export const handedAwaitingHim = world(async (d) => {
  const { taskId } = await handedTask(d);
  await workReport(d, (await claimTask(d))!, 'propose', { approvals: [email('office@maplecourt.example', 'November rent receipt')] });
  const [item] = await items(d, taskId);
  return { taskId, itemId: item.id, before: await snapshot(d), work: JSON.stringify((await d.get(`/api/tasks/work?taskId=${taskId}`)).data.record) };
});

/** The landlord task he handed over, beside one he did not hand over. */
export const handedAndNot = world(async (d) => {
  const { taskId } = await handedTask(d);
  const otherId = await addTask(d, 'Renew the parking permit', d.today(5));
  return { taskId, otherId };
});

/** Two things wait on his yes at once: the agent's draft of the next compass period, and the landlord receipt email. */
export const twoWaiting = world(async (d) => {
  await committedCompass(d);
  const draft = await draftsNext(d);
  const landlord = await handedAwaitingHim(d);
  return { draftId: draft.id, ...landlord };
});
