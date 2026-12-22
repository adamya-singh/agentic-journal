import type { BriefTaskRef, TaskBrief } from '@/lib/task-brief';
import { GROUP_JOBS } from '@/lib/horizon';
import { processDir, readInterviews } from '@/lib/interviews/store';
import { jobThreadId, listingIdOf, type JobThreadView } from '@/lib/interviews/thread';
import { cachedThread } from './load';
import { readThreads } from './store';

// A job's thread as the task workspace reads it: the workspace's services are told a job is there under the id
// "job-<listingId>" and given its brief from the casebook, the way an experiment is (lib/experiments/brief.ts).
// A thread is on no list, is never due and is never done or let go: its steps are.

const day = (iso: string | undefined) => {
  const at = Date.parse(iso ?? '');
  return Number.isFinite(at) ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }) : '';
};
const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const title = (thread: JobThreadView) => `${thread.company}: ${thread.role}`;

const ROUND_STATE: Record<JobThreadView['rounds'][number]['state'], string> = {
  done: 'done', upcoming: 'booked', capture: 'done, not written up', unconfirmed: 'its time passed, not confirmed that it took place', unscheduled: 'not booked', unrecorded: 'not recorded', cancelled: 'cancelled',
};

/**
 * Everything about the job in plain lines: what a chat about it is told, and (because it changes whenever the
 * job does) what OpenClaw's work on it is fingerprinted by.
 */
function told(thread: JobThreadView): string {
  const stored = readInterviews().processes.find((p) => p.listingId === thread.listingId);
  const lines = [
    `Job: ${thread.role} at ${thread.company}. Stage: ${thread.stageLabel}.${thread.appliedAt ? ` Applied ${day(thread.appliedAt)}.` : ''}`,
    'This is the one workspace for the whole hiring process. Each dated round is its own journal task (a step); between steps the job waits on the employer.',
  ];
  if (thread.rounds.length) {
    lines.push('', 'Rounds:', ...thread.rounds.map((round) => `- ${round.name}: ${ROUND_STATE[round.state]}${round.at ? `, ${day(round.at)}${round.time ? ` ${round.time}` : ''}` : ''}`));
  }
  if (thread.steps.length) {
    lines.push('', 'Steps (journal tasks):', ...thread.steps.map((step) =>
      `- [${step.open ? ' ' : 'x'}] ${step.text}${step.open ? (step.dueDate ? `, due ${step.dueDate}${step.dueTime ? ` ${step.dueTime}` : ''}` : '') : `, done ${day(step.completedAt)}`} (task id ${step.taskId})`));
  }
  if (stored?.notes.length) {
    const dir = processDir(stored);
    lines.push('', 'In the Interviews casebook:', ...stored.notes.map((note) => `- ${note.title} (${note.kind}): ${dir}/${note.file}`));
  }
  const { next, waitingOn, log } = thread.progress;
  if (next || waitingOn || log.length) {
    lines.push('', '## Progress', ...(next ? [`- **Next:** ${next}`] : []), ...(waitingOn ? [`- **Waiting on:** ${waitingOn}`] : []), ...log.map((line) => `- ${line}`));
  }
  return lines.join('\n');
}

/** What the workspace's stores need to know a job is there: an id and its words. */
export function jobRef(id: string): BriefTaskRef | null {
  if (!listingIdOf(id)) return null;
  const thread = cachedThread(id);
  return thread ? { task: { id, text: title(thread), notesMarkdown: told(thread) }, listType: 'have-to-do' } : null;
}

/**
 * The adopted threads that are still going, as the refs OpenClaw's work is kept by: a job waits on the employer
 * and is looked at for a reply the way a handed task is. A job with an outcome is left alone.
 */
export function liveJobRefs(): BriefTaskRef[] {
  return Object.entries(readThreads()).flatMap(([listingId, record]) => {
    if (!record.adoptedAt) return [];
    const id = jobThreadId(listingId);
    const thread = cachedThread(id);
    return thread?.open ? [{ task: { id, text: title(thread), notesMarkdown: told(thread) }, listType: 'have-to-do' as const }] : [];
  });
}

/** The brief of a job: its stage, what comes next, its rounds and steps, and what OpenClaw recorded for it. */
export function jobBrief(id: string, now = new Date()): TaskBrief | null {
  if (!listingIdOf(id)) return null;
  const thread = cachedThread(id);
  if (!thread) return null;
  const { next, waitingOn } = thread.progress;
  const upcoming = thread.rounds.find((round) => round.state === 'upcoming');
  return {
    id, listType: 'have-to-do', kind: 'task', title: title(thread), short: clip(title(thread), 44), group: GROUP_JOBS, course: null,
    when: { due: null, day: 'No date of its own: its steps are dated', left: null, zone: 'undated', implied: false, where: null, note: null },
    stakes: null,
    next: next ? { label: next, detail: waitingOn ? `Waiting on ${waitingOn}` : null, src: 'rule' } : null,
    steps: thread.steps.map((step) => ({ text: step.text, done: !step.open, src: 'jobs' as const })),
    facts: [
      { k: 'Stage', v: thread.stageLabel, src: 'jobs' },
      ...(thread.appliedAt ? [{ k: 'Applied', v: day(thread.appliedAt), src: 'jobs' as const }] : []),
      ...(upcoming ? [{ k: 'Next round', v: `${upcoming.name}, ${day(upcoming.at)}${upcoming.time ? ` ${upcoming.time}` : ''}`, src: 'jobs' as const }] : []),
      ...(waitingOn ? [{ k: 'Waiting on', v: waitingOn, src: 'jobs' as const }] : []),
    ],
    links: [
      ...(thread.postingUrl ? [{ label: 'Posting', href: thread.postingUrl, kind: 'posting' as const, src: 'jobs' as const }] : []),
      { label: 'Application', href: `/jobs?application=${thread.listingId}`, kind: 'app', src: 'jobs' },
      { label: 'Interviews casebook', href: thread.casebookHref, kind: 'app', src: 'jobs' },
    ],
    flags: [],
    related: thread.steps.map((step) => ({
      taskId: step.taskId, short: clip(step.text, 60), rel: 'step', day: step.open ? step.dueDate ?? 'No date' : `done ${day(step.completedAt)}`,
      state: step.open ? 'open' as const : 'done' as const, src: 'jobs' as const,
    })),
    runway: false,
    sections: [],
    history: [], notesMarkdown: told(thread), images: [], generatedAt: now.toISOString(), hook: null, agent: null,
  };
}
