// <dataDir>/results/labels.jsonl: his Good / Bad presses in the To review box, one JSON line per press. He can press
// the same item again, so the latest line per id wins.
import * as fs from 'fs';
import * as path from 'path';
import { rateReading, type Reaction } from './rate';
import type { LiveCheck, LiveContext } from './types';
import { num } from './words';

export const LABELS_PATH = 'results/labels.jsonl';

export interface Label {
  /** A name from results/list.md. */
  result: string;
  /** `${result}:${key}`, the key naming the thing he judged. */
  id: string;
  /** What the app was asked, and what it produced, as shown to him. */
  situation: string;
  output: string;
  outputLength: number;
  label: 'good' | 'bad';
  note?: string;
  /** When he pressed, and when the app produced the output. */
  at: string;
  producedAt: string;
}

/** Every label, the latest line per id; a line that is not a label is skipped. */
export function parseLabels(text: string | null): Label[] {
  const byId = new Map<string, Label>();
  for (const line of (text ?? '').split('\n')) {
    if (!line.trim()) continue;
    let label: Label;
    try {
      label = JSON.parse(line) as Label;
    } catch {
      continue;
    }
    if (typeof label?.id !== 'string' || typeof label.result !== 'string' || typeof label.at !== 'string') continue;
    if (label.label !== 'good' && label.label !== 'bad') continue;
    byId.delete(label.id);
    byId.set(label.id, label);
  }
  return [...byId.values()];
}

/** His labels for one result, as reactions. */
export function labelReactions(ctx: LiveContext, result: string): Reaction[] {
  return parseLabels(ctx.text(LABELS_PATH))
    .filter((label) => label.result === result)
    .map((label) => ({ good: label.label === 'good', at: label.at }));
}

/** Appends one press. */
export function appendLabel(dataDir: string, label: Label): void {
  const file = path.join(dataDir, LABELS_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(label)}\n`);
}

/** A result graded by his labels alone: the newest 20, judged once there are 10. */
export function labelCheck(result: string, floor: number): LiveCheck {
  return {
    result,
    check(ctx) {
      return rateReading(labelReactions(ctx, result), {
        last: 20,
        floor,
        min: 10,
        words: (good, of) => `You marked ${num(good)} of the last ${num(of)} good`,
      });
    },
  };
}
