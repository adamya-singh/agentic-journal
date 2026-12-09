// Worlds for the Experiments results: a made-up project of his, built as the Experiments page builds one.
import { world, type Doors } from '../kit/checks';

const QUESTION = 'Can the pendulum swing up from rest in under 5 s?';

/** A new project, "Pendulum Swing-Up", with one direction and one experiment running in it. */
export const runningExperiment = world(async (d) => {
  const { project } = await d.post('/api/experiments', { op: 'add-project', name: 'Pendulum Swing-Up' });
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', project, name: 'Energy shaping' });
  const { experiment } = await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, question: QUESTION, status: 'running' } });
  return { project: project as string, id: experiment.id as string };
});

/** The line under the experiment on the Experiments page's sky. */
export async function underIt(d: Doors, project: string, id: string): Promise<string | undefined> {
  const forms = (await d.get(`/api/experiments?project=${project}`)).data.sunrise.forms as Record<string, { name: string; next: string }>;
  return Object.values(forms).find((f) => f.name.endsWith(QUESTION) && f.name.startsWith(id))?.next;
}
