// Two tasks that are one piece of work. The Canvas sync makes one task per Canvas assignment, but a module often
// asks for one piece of work that hands in more than one thing ("watch the talk, then post on the board and send
// the Plus 1"), and he sees two cards whose next step is the same. A task is one piece of work with one deadline;
// a Canvas assignment is something it hands in, a step of it. So two such tasks are folded into one, by the brief
// worker with the merge he uses himself (app/api/tasks/brief-agent/worker.ts, app/api/tasks/merge).
// This is the rule that says when, read from the steps OpenClaw's brief fill found. No model is asked.
// Pure: no filesystem.
import { isGenericLink } from '@/lib/deep-link';
import { GROUP_JOBS, groupFor } from '@/lib/horizon';

/** What the rule reads of a task. */
export interface SameWorkTask {
  id: string;
  text: string;
  listType: string;
  dueDate?: string;
  dueTimeStart?: string;
  dueTimeEnd?: string;
  parentTaskId?: string;
  completed?: boolean;
  isDaily?: boolean;
}

/** What the rule reads of a task's stored brief fill: its steps, and its next step (which counts as one). */
export interface SameWorkLayer {
  steps: { text: string; href?: string }[];
  next: { label: string; href?: string } | null;
}

/** An open task with its stored fill. `excluded`: the caller knows it never folds (a step of a job's thread). */
export interface SameWorkCandidate {
  task: SameWorkTask;
  layer: SameWorkLayer | null;
  excluded?: boolean;
}

/** The step both tasks must do, as the first task says it. */
export interface SharedStep { text: string; href: string }

// Query parameters that only say where a link was shared from, never which thing it is.
const TRACKING = /^(utm_.*|si|fbclid|gclid|dclid|mc_cid|mc_eid|ref|ref_src|igshid|feature|module_item_id)$/i;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,}$/;

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(url.pathname)?.[1] ?? null;
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

/**
 * The key two step links are compared by, or null when the link says nothing about which work it is. A YouTube
 * video is its id (youtu.be/X and youtube.com/watch?v=X are one video, whatever `si` or `t` says). Anything else is
 * its host (without www.), path (without a trailing slash) and the query parameters that pick the thing, sorted;
 * the fragment and the protocol do not count. Null for what is not a web link, the Journal's own pages, a course
 * home or list page or a site's front page (lib/deep-link.ts), and a Canvas wiki page: a module's "what to do"
 * page is shared by everything in the module, so it says nothing about two tasks being one.
 */
export function stepLinkKey(href: string | undefined | null): string | null {
  if (!href) return null;
  let url: URL;
  try { url = new URL(href); } catch { return null; }   // a relative link is the Journal's own
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'localhost' || /^127\./.test(host) || host === '[::1]' || host.endsWith('.ts.net')) return null;
  if (isGenericLink(href)) return null;
  const video = youtubeId(url);
  if (video) return `youtube:${video}`;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (/^\/courses\/\d+\/pages(\/|$)/.test(path)) return null;
  const query = [...url.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)));
  const q = new URLSearchParams(query).toString();
  return `${host}${path}${q ? `?${q}` : ''}`;
}

/** The course label a task's title starts with ("[Data Context] Plus 1" → "data context"), or null. */
export function courseLabel(text: string): string | null {
  const label = /^\s*\[([^\]]+)\]/.exec(text)?.[1]?.replace(/\s+/g, ' ').trim().toLowerCase();
  return label || null;
}

/** The specific step links of a fill, by key, each with the step that names it (in step order, the next step last). */
function stepLinks(layer: SameWorkLayer | null): Map<string, SharedStep> {
  const out = new Map<string, SharedStep>();
  if (!layer) return out;
  const steps = [...layer.steps, ...(layer.next ? [{ text: layer.next.label, href: layer.next.href }] : [])];
  for (const step of steps) {
    const key = stepLinkKey(step.href);
    if (key && !out.has(key)) out.set(key, { text: step.text.replace(/\s+/g, ' ').trim(), href: step.href! });
  }
  return out;
}

/** Whether a task can be folded by this rule at all: open, not a daily, not a job's or an assessment's task. */
function foldable(c: SameWorkCandidate): boolean {
  if (c.excluded || c.task.completed || c.task.isDaily || !c.layer) return false;
  const label = /^\s*\[([^\]]+)\]/.exec(c.task.text)?.[1]?.trim() ?? '';
  return groupFor(c.task.text, label, c.task.listType) !== GROUP_JOBS;
}

/**
 * The step that makes two open tasks one piece of work, or null when they are not. They are when all of these hold:
 * - both can fold (open, not a daily, not a job's or an assessment's task, not excluded by the caller) and both have
 *   a stored fill;
 * - their titles start with the same course label;
 * - both have a due date, and the same date, start time and end time;
 * - both are top-level tasks, or subtasks of the same task;
 * - one specific step link (stepLinkKey) is among the steps of both, the next step counting as a step: something
 *   both must do, not a page both merely mention.
 */
export function sameWork(a: SameWorkCandidate, b: SameWorkCandidate): SharedStep | null {
  if (a.task.id === b.task.id || !foldable(a) || !foldable(b)) return null;
  const label = courseLabel(a.task.text);
  if (!label || label !== courseLabel(b.task.text)) return null;
  if (!a.task.dueDate || a.task.dueDate !== b.task.dueDate) return null;
  if ((a.task.dueTimeStart ?? '') !== (b.task.dueTimeStart ?? '') || (a.task.dueTimeEnd ?? '') !== (b.task.dueTimeEnd ?? '')) return null;
  if ((a.task.parentTaskId ?? '') !== (b.task.parentTaskId ?? '')) return null;
  const theirs = stepLinks(b.layer);
  for (const [key, step] of stepLinks(a.layer)) if (theirs.has(key)) return step;
  return null;
}

/**
 * The first pair of tasks that are one piece of work, in the order given, with the step they share. With `only`,
 * just pairs that include that task (the one whose fill was just stored). `apart` says a pair must not be folded
 * (he took a merge of the two back).
 */
export function findSameWork(
  candidates: SameWorkCandidate[],
  opts: { only?: string; apart?: (a: string, b: string) => boolean } = {},
): { a: SameWorkCandidate; b: SameWorkCandidate; shared: SharedStep } | null {
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i]!, b = candidates[j]!;
      if (opts.only && a.task.id !== opts.only && b.task.id !== opts.only) continue;
      if (opts.apart?.(a.task.id, b.task.id)) continue;
      const shared = sameWork(a, b);
      if (shared) return { a, b, shared };
    }
  }
  return null;
}

/**
 * Which of two tasks found to be one piece of work stays: the one with more of his own work in it (`work`, counted
 * by the caller), else the older (`position`: lower is older, the order the lists keep tasks in). Never a tie.
 */
export function pickStaying<T extends { work: number; position: number }>(a: T, b: T): { into: T; from: T } {
  if (a.work !== b.work) return a.work > b.work ? { into: a, from: b } : { into: b, from: a };
  return a.position <= b.position ? { into: a, from: b } : { into: b, from: a };
}

/** The note the merge carries: that the Journal folded the two itself, and why, in plain words. */
export function sameWorkNote(into: SameWorkTask, from: SameWorkTask, shared: SharedStep): string {
  const due = `${into.dueDate}${into.dueTimeStart ? ` ${into.dueTimeStart}${into.dueTimeEnd ? `–${into.dueTimeEnd}` : ''}` : ''}`;
  const step = shared.text.length > 160 ? `${shared.text.slice(0, 159)}…` : shared.text;
  return `The Journal folded these two tasks into one by itself; Adamya did not ask. Both are due ${due} and both have the step “${step}” (${shared.href}), so they are one piece of work that hands in two things: “${into.text}” and “${from.text}”.`;
}
