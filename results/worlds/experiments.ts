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

/**
 * A new project, "Pendulum Swing-Up", with what a project's chat must be told: a direction, an experiment that ran and
 * found something, one planned, and a note of his.
 */
export const wholeProject = world(async (d) => {
  const { project } = await d.post('/api/experiments', { op: 'add-project', name: 'Pendulum Swing-Up' });
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', project, name: 'Energy shaping' });
  const ran = { question: QUESTION, answer: 'Yes: up in 3.2 s from rest with the energy pump.' };
  await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, status: 'worked', ...ran } });
  const planned = { question: 'Does the swing-up survive a 20 % heavier bob?' };
  await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, status: 'planned', ...planned } });
  const note = 'The motor driver browns out above 2 A: keep the pump gain under 0.8.';
  await d.post('/api/experiments/notes', { project, text: note });
  return { project: project as string, direction: direction.name as string, ran, planned, note };
});

/** What OpenClaw was told in the first turn of a project's chat ("Ask OpenClaw about this project"), opened as the page opens it. */
export async function askProject(d: Doors, project: string, text: string): Promise<string> {
  // The page keeps the project's chats under "exp-project" for the first project, "exp-<project>-project" for another.
  const taskId = project === 'so-arm-101' ? 'exp-project' : `exp-${project}-project`;
  await d.post('/api/tasks/brief-chat', { action: 'send', taskId, text });
  for (let tries = 0; tries < 60; tries++) {
    const turn = (await d.sent()).find((s) => s.via === 'openclaw' && s.args[0] === 'agent')?.args;
    if (turn) return turn[turn.indexOf('--message') + 1] ?? '';
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return '';
}
