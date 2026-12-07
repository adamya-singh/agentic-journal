// His own notes on a project, shown at the foot of its Experiments page, newest first: notes.json in the project's
// folder (projects.ts: experiments/notes.json for the first project). Qwen Feature Playground starts with the one
// note he gave it (seed-qwen.ts); the file is written on the first change. Synchronous, as the record's store is.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonFileAtomic } from '../backend-data.ts';
import { ExperimentError, QWEN_PROJECT, projectDir, projectFileName, requireProject } from './projects.ts';
import { SEED_QWEN_NOTES } from './seed-qwen.ts';
import { FIRST_PROJECT, type ProjectNote } from './types.ts';

export const NOTE_MAX = 20_000;
const SEEDS: Record<string, ProjectNote[]> = { [QWEN_PROJECT]: SEED_QWEN_NOTES };

const file = (project: string) => path.join(projectDir(project), 'notes.json');
type Kept = { version: 1; notes: ProjectNote[] };
function readKept(project: string): Kept {
  requireProject(project);
  try {
    return JSON.parse(fs.readFileSync(file(project), 'utf8')) as Kept;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, notes: structuredClone(SEEDS[project] ?? []) };
    throw new ExperimentError(`The notes could not be read. Check ${projectFileName(project, 'notes.json')}.`, 500);
  }
}
const newestFirst = (notes: ProjectNote[]) => [...notes].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

/** A project's notes, newest first. */
export function readNotes(project: string = FIRST_PROJECT): ProjectNote[] {
  return newestFirst(readKept(project).notes);
}

/**
 * One change to a project's notes, answered with all of them, newest first. No `id`: a new note. An `id` with text:
 * that note's new words (it keeps when it was written). An `id` with no text: that note is removed.
 */
export function changeNote(project: string, input: { id?: unknown; text?: unknown }, now = new Date()): ProjectNote[] {
  if (input.text !== undefined && typeof input.text !== 'string') throw new ExperimentError('Send the note as text.');
  if (input.id !== undefined && input.id !== null && typeof input.id !== 'string') throw new ExperimentError('Name the note by its id.');
  const text = (input.text ?? '').trim();
  if (text.length > NOTE_MAX) throw new ExperimentError(`A note can be ${NOTE_MAX.toLocaleString('en-US')} characters at most; this one is ${text.length.toLocaleString('en-US')}.`);
  const kept = readKept(project);
  const id = typeof input.id === 'string' && input.id !== '' ? input.id : null;
  if (id === null) {
    if (text === '') throw new ExperimentError('Write something in the note first.');
    kept.notes.push({ id: `n${now.getTime().toString(36)}${crypto.randomBytes(3).toString('hex')}`, text, at: now.toISOString() });
  } else {
    const at = kept.notes.findIndex((note) => note.id === id);
    if (at < 0) throw new ExperimentError('That note is gone: it was removed, or the page is out of date.', 404);
    if (text === '') kept.notes.splice(at, 1);
    else kept.notes[at] = { ...kept.notes[at]!, text };
  }
  writeJsonFileAtomic(file(project), kept);
  return newestFirst(kept.notes);
}
