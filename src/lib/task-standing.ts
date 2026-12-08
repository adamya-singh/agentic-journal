// Where a task stands, from the places that really say so, and what that changes in what the home page shows.
// - Its Progress ("## Progress": Next, Waiting on) is the one record of where it stands: the task's own notes, or
//   for a step of an adopted job thread, that thread's progress (lib/task-progress.ts reads both the same way).
// - Its workspace's checklist (the Work tab's "- [ ]" lines, as he and OpenClaw tick them) says which steps are
//   done.
// - OpenClaw's brief fill (lib/brief-agent.ts) is a picture taken at one moment: when the progress or the work
//   has moved on since, the fill's next step is stale and the progress (or the checklist) says it instead.
// Pure: the routes, the loaders and the tests share it.
import type { WorkBlock } from '@/lib/shapes/work';
import { hookLimits } from '@/lib/shapes/hook';
import type { TaskBrief } from '@/lib/task-brief';
import type { ProgressView } from '@/lib/task-progress';

/** One line of a workspace checklist. */
export interface WorkItem { text: string; done: boolean }

const CHECK = /^\s*[-*]\s+\[( |x|X)\]\s+(.+?)\s*$/;
/** A step's words as he reads them: no markdown links, bold, code marks or trailing colon. */
export function plainStep(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(<?[^)>\s]+>?\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every "- [ ]" / "- [x]" line of the work's checklist blocks, in order. Empty when it has none. */
export function workChecklist(blocks: readonly WorkBlock[] | null | undefined): WorkItem[] {
  const out: WorkItem[] = [];
  for (const block of blocks ?? []) {
    if (block.kind !== 'checklist') continue;
    for (const line of block.body.split('\n')) {
      const m = CHECK.exec(line);
      const text = m ? plainStep(m[2]) : '';
      if (m && text !== '') out.push({ text, done: m[1] !== ' ' });
    }
  }
  return out;
}

/**
 * Whether his part is done while the task waits on someone outside. Never when a checklist item before the last
 * is still open: that one is his to do now. Otherwise when OpenClaw said so with the wait (`partDone`), or, until
 * it does, when the workspace checklist has at least two items and every one before the last is ticked (the last
 * is what happens after the reply: record the date, read the answer).
 */
export function hisPartDone(wait: { partDone?: boolean } | null | undefined, items: readonly WorkItem[]): boolean {
  if (!wait) return false;
  const earlier = items.slice(0, -1);
  if (earlier.some((item) => !item.done)) return false;
  if (wait.partDone === true) return true;
  return items.length >= 2;
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'on', 'in', 'for', 'with', 'your', 'my', 'it', 'its', 'at', 'by', 'from', 'once', 'when']);
const words = (text: string) => plainStep(text).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !STOP.has(word));

/**
 * Whether two lines name the same step: the same words, one inside the other, or most of the shorter one's words
 * in the longer ("Record the confirmed interview date" and "Record confirmed interview date/time once … invite").
 */
export function sameStep(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (x.length === 0 || y.length === 0) return false;
  const one = x.join(' '), two = y.join(' ');
  if (one === two || one.includes(two) || two.includes(one)) return true;
  const shorter = x.length <= y.length ? x : y;
  const longer = new Set(x.length <= y.length ? y : x);
  return shorter.filter((word) => longer.has(word)).length / shorter.length >= 0.6;
}

/**
 * The line a form says as its next step when the fill's is stale: the progress Next when the progress moved on
 * after the fill, else the first unticked checklist item when the work did. Null keeps the fill's.
 */
export function freshNext(input: { progressNext?: string; progressNewer: boolean; workNewer: boolean; items: readonly WorkItem[] }): string | null {
  const next = input.progressNext?.trim();
  if (input.progressNewer && next) return next;
  if (input.workNewer) return input.items.find((item) => !item.done)?.text ?? null;
  return null;
}

/** At most this many later steps stand behind a hovered form; past it the last one says how many more. */
export const LATER_STEPS_MAX = 3;

/**
 * The steps after the one a form shows as next, in order, open ones only: what stands behind it under the pointer.
 * One source: the workspace checklist when the task has one (it is what gets ticked), else the brief's steps. The
 * current step is the open one the next line names; when it names none, the first open step is taken as the one it
 * stands for, so no step is said twice.
 */
export function laterSteps(input: { next: string; checklist: readonly WorkItem[]; steps: readonly WorkItem[] }): { steps: string[]; more: number } {
  const source = input.checklist.length > 0 ? input.checklist : input.steps;
  const open = source.filter((item) => !item.done).map((item) => plainStep(item.text)).filter((text) => text !== '');
  const said = input.next.trim();
  const at = said === '' ? 0 : open.findIndex((text) => sameStep(text, said));
  const after = open.slice(Math.max(0, at) + 1).filter((text, index, all) =>
    !sameStep(text, said) && all.findIndex((other) => other.toLowerCase() === text.toLowerCase()) === index);
  const steps = after.slice(0, LATER_STEPS_MAX);
  return { steps, more: after.length - steps.length };
}

/**
 * The brief with its next step as fresh as where the task stands. When the progress moved on after OpenClaw's fill
 * read the task (the fill fingerprint it read is not the task's now) and says what is Next, that is the next step;
 * else when the workspace's work was written after the fill read it, its first unticked checklist item is. Both the
 * brief's Next and the hook's next (the form's line on the sky) say it, so the card, its glance, the steps behind it
 * and the brief pane agree. A brief with no fill, or a fill that is still current, is left as it is.
 */
export function withFreshNext(brief: TaskBrief, input: {
  progress: ProgressView;
  made: { fingerprint: string; at: string } | null;   // what the fill's layer was made from (brief-agent layerOrigin)
  fingerprint: string;                                // the task's fill fingerprint now (brief-agent fillFingerprint)
  work: { blocks: readonly WorkBlock[] | null; updatedAt?: string } | null;   // the workspace's own version of the work
}): TaskBrief {
  const { made } = input;
  if (made === null) return brief;
  const wrote = Date.parse(input.work?.updatedAt ?? '');
  const items = workChecklist(input.work?.blocks ?? brief.hook?.work?.blocks);
  const line = freshNext({
    progressNext: input.progress.next,
    progressNewer: made.fingerprint !== input.fingerprint,
    workNewer: input.work?.blocks != null && Number.isFinite(wrote) && wrote > Date.parse(made.at),
    items,
  });
  if (line === null) return brief;
  const said = plainStep(line);
  const short = said.length <= hookLimits.next ? said : `${said.slice(0, hookLimits.next - 1).replace(/\s+\S*$/, '').trimEnd()}…`;
  const waiting = input.progress.waitingOn ? `Waiting on ${input.progress.waitingOn}` : null;
  return {
    ...brief,
    next: { label: said, detail: waiting, src: 'notes' },
    ...(brief.hook ? { hook: { ...brief.hook, next: short } } : {}),
  };
}
