// Worlds for the Compass results: a made-up short-term compass in OpenClaw's workspace, changed only as the compass
// skill changes it (compass.py, run once per command; the fake home's compass is a git repo of its own).
import { world, type Doors } from '../kit/checks';

export interface Period { id: string; title: string }

/** A compass file (the live one or a draft) for the period from `start` to `end`, days from today. */
function compassText(d: Doors, title: string, start: number, end: number): { period: Period; text: string } {
  const [from, to, review] = [d.today(start), d.today(end), d.today(end - 21)];
  const id = `${from}--${to}`;
  const sections = ['Period', 'Relation to the long-term compass', 'Focus', 'Not now', 'Flow', 'Signals', 'For agents']
    .map((h) => `## ${h}\n\n- ${h} of "${title}".\n`).join('\n');
  const text = `---\nkind: short-term\nperiod: ${id}\ntitle: "${title}"\nstart: ${from}\nend: ${to}\nreview_by: ${review}\nupdated: ${from}\nversion: 1\n---\n\n# Compass\n\n${sections}`;
  return { period: { id, title }, text };
}

/** The compass CLI, one command as the skill runs it. */
export const compassCli = (d: Doors, ...args: string[]) => d.cliOnce('compass', 'compass.py', ...args);

/** The compass the agent opened four weeks ago: "Ship the pendulum demo", eight weeks long. */
export const currentCompass = world(async (d) => {
  const { period, text } = compassText(d, 'Ship the pendulum demo', -28, 27);
  await d.agentFile('compass/short-term/compass.md', text);
  return period;
});

/** The agent registers its draft of the next period, as a Pulse does when the period is ending. */
export async function draftsNext(d: Doors): Promise<Period> {
  const { period, text } = compassText(d, 'Write up the pendulum results', 28, 76);
  const file = await d.agentFile(`compass/.scratch/draft-${period.id}.md`, text);
  await compassCli(d, 'draft', '--from', file, '--period', period.id);
  return period;
}

/** What the Compass page shows. */
export const compassPage = async (d: Doors) => (await d.get('/api/compass')).data;

/** The current compass, committed as the agent commits it once a period is open. */
export const committedCompass = world(async (d) => {
  const period = await currentCompass(d);
  await compassCli(d, 'commit', '-m', `compass(period): open ${period.id}`, '--as', 'adamya');
  return period;
});

/** A mid-period edit as the agent makes it before asking him: one more Focus bet, written into compass.md. */
export async function agentEdits(d: Doors): Promise<void> {
  const { text } = compassText(d, 'Ship the pendulum demo', -28, 27);
  await d.agentFile('compass/short-term/compass.md', text.replace('## Focus\n\n', '## Focus\n\n- Also ship the cart-pole demo this period.\n'));
}
