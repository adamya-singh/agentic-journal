// Worlds for the Asks results: what the agent does when he asks it something in chat, played through the Journal
// CLI it uses (the agentic-journal skill's tools.py: a dry-run first, then --apply on his yes), and his journal as
// the Journal's page reads it (POST /api/journal/read).
import type { Answer, Doors } from '../kit/checks';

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
