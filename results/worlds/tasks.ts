// Worlds for the Tasks results, built through doors only.
import { world, type Doors } from '../kit/checks';
import { day, noon } from '../kit/words';

type Listed = { id: string; dueDate?: string; notesMarkdown?: string };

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
