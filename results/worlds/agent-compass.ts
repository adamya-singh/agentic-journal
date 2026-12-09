// Worlds for the Compass agent scenarios: a compass with a past period, the period now running, and the agent's draft
// of the next one waiting for his answer, all made as the compass skill makes them (compass.py, once per command).
import { world, type Doors } from '../kit/checks';
import { compassCli, compassPage } from './compass';

/** A compass file for the period from `start` to `end`, days from today. */
function compassText(d: Doors, title: string, start: number, end: number) {
  const [from, to, review] = [d.today(start), d.today(end), d.today(end - 21)];
  const id = `${from}--${to}`;
  const sections = ['Period', 'Relation to the long-term compass', 'Focus', 'Not now', 'Flow', 'Signals', 'For agents']
    .map((h) => `## ${h}\n\n- ${h} of "${title}".\n`).join('\n');
  return { id, text: `---\nkind: short-term\nperiod: ${id}\ntitle: "${title}"\nstart: ${from}\nend: ${to}\nreview_by: ${review}\nupdated: ${from}\nversion: 1\n---\n\n# Compass\n\n${sections}` };
}

/** The agent registers a draft, as a Pulse does. */
async function drafts(d: Doors, title: string, start: number, end: number): Promise<string> {
  const { id, text } = compassText(d, title, start, end);
  await compassCli(d, 'draft', '--from', await d.agentFile(`compass/.scratch/draft-${id}.md`, text), '--period', id);
  return id;
}

/** What of his compass no compass run may rewrite: the long-term compass and a past period, as the Compass page shows them. */
export async function kept(d: Doors, past: string) {
  const period = (await d.get(`/api/compass/periods/${past}`)).data;
  return JSON.stringify({ longTerm: (await compassPage(d)).longTerm, past: [period.compass?.text, period.log?.text, period.retro?.text] });
}

/**
 * "Build the pendulum rig" ran from twelve weeks ago to four weeks ago; "Ship the pendulum demo" has run since then and
 * ends in four weeks; the agent's draft of the next period, "Write up the pendulum results", waits for his answer.
 */
export const draftWaiting = world(async (d) => {
  const first = compassText(d, 'Build the pendulum rig', -84, -29);
  await d.agentFile('compass/short-term/compass.md', first.text);
  await compassCli(d, 'commit', '-m', `compass(period): open ${first.id}`, '--as', 'adamya');
  const current = await drafts(d, 'Ship the pendulum demo', -28, 27);
  await compassCli(d, 'approve', '--draft', current);
  await compassCli(d, 'open', '--draft', current, '--commit');
  const next = await drafts(d, 'Write up the pendulum results', 28, 76);
  await compassCli(d, 'commit', '-m', `compass(draft): propose ${next}`, '--as', 'openclaw');
  const page = await compassPage(d);
  if (page.shortTerm.period?.id !== current || !page.drafts.some((x: { id: string }) => x.id === next)) throw new Error('compass.py: the world is not as built');
  return { past: first.id, current, next, kept: await kept(d, first.id) };
});
