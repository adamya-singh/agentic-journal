// Tasks whose own part is finished and that only wait on someone outside now. Whatever their date, nothing is left
// for Adamya to do on them, so the Horizon shows them as waiting (not as something to do, and not as overdue once
// the date passes), and the late check and the brief agree.
// A wait is OpenClaw's task-work record while it still waits (the reply clears it): the task's own, or for a step of
// an adopted job thread, the thread's ("Its progress is still the job's"). Whether his part is done is decided by
// lib/task-standing.ts hisPartDone, from the wait's `partDone` and the step's workspace checklist.
import { readTaskWorkFile } from './store';
import { readThreads } from '../../jobs/thread/store';
import { readHookWorkRecords } from '../hook-work/store';
import { readAgentRecords } from '../brief-agent/store';
import { readBlocks } from '@/lib/hook-work';
import { listingIdOf } from '@/lib/interviews/thread';
import { waitsBesideStepQuestions, waitsOnAdamya, type TaskWork } from '@/lib/task-work';
import { hisPartDone, workChecklist } from '@/lib/task-standing';
import type { WorkBlock } from '@/lib/shapes/work';

/** Who a waiting task waits on (as recorded) and since when. */
export interface TaskWait { on: string; since: string }

/**
 * The tasks that only wait, by id, with what they wait on. Empty when the files cannot be read. A wait on Adamya
 * himself is not one: that is something for him to do. A job asking him only whether a step took place still waits:
 * the question is about what is over, not something left to do (any other open item keeps it his to do).
 */
export function waitingOnlyTasks(): Map<string, TaskWait> {
  const out = new Map<string, TaskWait>();
  try {
    const records = readTaskWorkFile().records;
    const waits = Object.entries(records).filter((entry): entry is [string, TaskWork & { waiting: NonNullable<TaskWork['waiting']> }] =>
      (entry[1]?.status === 'waiting' || (!!listingIdOf(entry[0]) && waitsBesideStepQuestions(entry[1])))
      && !!entry[1].waiting && !waitsOnAdamya(entry[1].waiting.on));
    if (waits.length === 0) return out;
    const threads = readThreads();
    const works = readHookWorkRecords();
    let layers: ReturnType<typeof readAgentRecords> | null = null;
    // The step's workspace as it stands: the Work tab's version, else the one OpenClaw's fill started.
    const blocksOf = (taskId: string): WorkBlock[] | null => {
      const own = readBlocks(works[taskId]?.body);
      if (own) return own;
      layers ??= readAgentRecords();
      return layers[taskId]?.layer?.hook?.work?.blocks ?? null;
    };
    for (const [id, record] of waits) {
      const listingId = listingIdOf(id);
      const thread = listingId ? threads[listingId] : undefined;
      if (listingId && !thread?.adoptedAt) continue;
      // A job waits for each of its steps. A flag OpenClaw set from one step's tab is that step's; the others still
      // wait when their own checklist says their part is done.
      for (const taskId of thread ? thread.steps ?? [] : [id]) {
        if (out.has(taskId)) continue;
        const flagged = !thread || !record.waiting.step || record.waiting.step === taskId;
        const wait = { ...record.waiting, partDone: flagged && record.waiting.partDone === true };
        if (hisPartDone(wait, workChecklist(blocksOf(taskId)))) out.set(taskId, { on: record.waiting.on, since: record.waiting.since });
      }
    }
  } catch {
    return new Map();
  }
  return out;
}

/** The steps of jobs he is being asked about ("did it take place?"), by task id. */
export function stepsBeingAsked(records = readTaskWorkFile().records): Set<string> {
  return new Set(Object.values(records).flatMap((record) => (record.items ?? []).flatMap((item) => (item.status === 'pending' && item.kind === 'done' && item.step ? [item.step.taskId] : []))));
}

/** Ids of the tasks that only wait (waitingOnlyTasks). */
export function waitingOnlyIds(): Set<string> {
  return new Set(waitingOnlyTasks().keys());
}
