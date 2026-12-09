// How the page names an experiment where there is room for little: one that has started by its number, one that is
// planned or ready (no number yet: lib/experiments/types.ts's shownNumber) by its planned number, "P13" (planNumber),
// or by its question cut short when it has neither. In a sentence it is types.ts's experimentWords. Its key (`id`) is
// only in what is sent to the Journal.
import { shownLabel, type Experiment } from '@/lib/experiments/types';

export const clip = (text: string, limit: number) => { const clean = text.replace(/\s+/g, ' ').trim(); return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`; };
/** As a link or a tag: its number, its planned number, or its question cut short. */
export const short = (e: Pick<Experiment, 'id' | 'number' | 'status' | 'question'>, limit = 36) => shownLabel(e) || `“${clip(e.question, limit)}”`;
