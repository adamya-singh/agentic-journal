// Worlds for the Experiments agent scenarios: a made-up project whose one experiment has finished, with the numbers
// that carry its result in its record, built as the Experiments page builds one.
import { world, type Doors } from '../kit/checks';

export const RECORD = {
  question: 'Can the pendulum swing up from rest in under 5 s?',
  answer: 'Yes: energy shaping swung it up in 3.8 s on average, and 31 of 50 tries (62%) were caught at the top.',
  numbers: ['3.8 s mean swing-up time', '31 of 50 tries caught (62%)', 'PD baseline: 0 of 50 swung up'],
  details: 'Symptom: the PD controller alone never swung the pendulum up from rest (0 of 50 tries). We ran energy shaping with gain k = 0.4 and a 20 degree catch window, 50 tries. ' +
    'Mechanism: each swing pumps in energy until the total matches the upright energy, then the LQR catch takes over. ' +
    'The 19 missed catches came in too fast and overshot the 20 degree window. Decision: lower the gain to 0.3 in the next run.',
};

/** Every number the experiment's record holds, as numbers. */
export const recordNumbers = (text: string) => [...text.matchAll(/(?<![\w.])\d[\d,]*(?:\.\d+)?(?![\w])/g)].map((m) => Number(m[0].replace(/,/g, '')));

/** "Pendulum Swing-Up", a project of his, with one experiment that finished and worked. */
export const finishedExperiment = world(async (d: Doors) => {
  const { project } = await d.post('/api/experiments', { op: 'add-project', name: 'Pendulum Swing-Up' });
  const { direction } = await d.post('/api/experiments', { op: 'add-direction', project, name: 'Energy shaping' });
  const { experiment } = await d.post('/api/experiments', { op: 'create', project, experiment: { direction: direction.id, question: RECORD.question, status: 'running' } });
  await d.post('/api/experiments', { op: 'update', project, id: experiment.id, seen: true, patch: { status: 'worked', answer: RECORD.answer, numbers: RECORD.numbers, details: RECORD.details } });
  const record = (await d.get(`/api/experiments?project=${project}`)).data;
  const saved = (record.experiments ?? record.store?.experiments ?? []).find((e: { id: string }) => e.id === experiment.id);
  if (!saved || saved.status !== 'worked') throw new Error('POST /api/experiments: the experiment did not finish');
  const text = [saved.question, saved.answer, ...saved.numbers, saved.details, saved.notes, saved.id, saved.number ?? '', saved.when].join('\n');
  return {
    project: project as string, id: experiment.id as string, workspace: `exp-${project}-${experiment.id}`,
    /** The record as text, every number in it, the day it ran (YYYY-MM-DD) and its number in the project ("00": 0). */
    record: text, allowed: recordNumbers(text), when: saved.when as string, number: Number(saved.number ?? saved.id),
  };
});
