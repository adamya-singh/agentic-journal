import { isOpenLate, mutateLateChecks, readLateRecords, readVisibleLateChecks, type LateCheckRecord } from './store';
import type { LateProposal } from '@/lib/late-check';
import { impliedOaDue, parseDue, shortenTask } from '@/lib/horizon';
import { formatWhen } from '@/lib/done-at';
import { cardAskText } from '@/lib/sunrise/late-check-view';
import { openTaskRefs } from '../brief/build';
import { readOpenProposals } from '../done-proposals/store';
import { openStep, type StepNext } from '../steps/finish';
import { taskProblem } from '../steps/task';
import { stepEndedAt } from '../steps/time';

// "<task> looks done": OpenClaw found something that shows an ordinary task is finished (POST /api/tasks/progress with
// stepDone and no word of his). The task is not touched. It is kept as a proposal like the overdue check's, in the same
// file, and Adamya answers it on the same card: Done makes the whole move (run.ts acceptLateCheck), Not yet drops it.
// One card per task: said again it stays one, and new evidence joins it. What he answered is not asked again.

const EVIDENCE_MAX = 4;
/** The same evidence whatever its case, spaces and punctuation. */
const sameWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export type CardAnswer = { ok: true; text: string } | { ok: false; error: string; status: number };

export function proposeDone(
  input: { taskId: string; proof: string; at?: string; next?: StepNext; said: { did: string; next?: string } },
  now = new Date(),
): CardAnswer {
  const { taskId, proof, next, said } = input;
  const refuse = (error: string, status = 409): CardAnswer => ({ ok: false, error, status });
  const open = openStep(taskId);
  if (!open) return refuse(`No open task has the id ${taskId}.`, 404);
  const { task, listType } = open;
  // Whatever his Done would be refused for is refused now, while OpenClaw can still put it right.
  const wrong = taskProblem(task, next, now);
  if (wrong) return refuse(wrong.error, wrong.status);
  if (openTaskRefs().some((ref) => ref.task.parentTaskId === taskId)) return refuse('It has open subtasks: they are finished or removed first.');

  const key = sameWords(proof);
  const mine = readLateRecords(now).filter((record) => record.taskId === taskId && record.card);
  const answered = mine.find((record) => !isOpenLate(record) && record.card!.proofs.some((one) => sameWords(one) === key));
  if (answered) {
    return refuse(`Adamya was already asked about this evidence and answered ${answered.status === 'accepted' ? 'Done, then took it back' : 'Not yet'} (${formatWhen(new Date(answered.updatedAt))}). He is not asked again: leave the task open unless something new shows it is finished.`);
  }

  // Its time is said only when it is known: told, or the end of what was booked from one time to another.
  const known = input.at || (task.dueTimeEnd ? 'booked' : undefined);
  const completedAt = known ? stepEndedAt(task, input.at, now).toISOString() : undefined;
  const at = now.toISOString();
  const proposal = mutateLateChecks((data) => {
    const [last, ...older] = data.records.filter((record) => record.taskId === taskId && isOpenLate(record)).reverse();
    for (const record of older) Object.assign(record, { status: 'declined', updatedAt: at });
    const due = parseDue(task) ?? (listType === 'have-to-do' ? impliedOaDue(task) : null);
    const record: LateCheckRecord = last ?? {
      id: crypto.randomUUID(), taskId, listType, title: task.text, short: shortenTask(task.text).short, due: due?.toISOString() ?? '',
      auto: false, from: 'chat', status: 'proposed', sessionKey: '', createdAt: at, updatedAt: at,
    };
    if (!last) data.records.push(record);
    // A check of his own that said "done" keeps its facts beside this one; any other verdict is out of date now.
    const was = record.proposal?.verdict === 'done' ? record.proposal : undefined;
    const evidence = [proof, ...(was?.evidence ?? []).filter((line) => sameWords(line) !== key)].slice(0, EVIDENCE_MAX);
    // A wait would keep the task open, and this says it is finished.
    const follows = [next, was?.next].find((one) => one && one.kind !== 'wait');
    const made: LateProposal = {
      verdict: 'done', reason: '', evidence, ...(completedAt ?? was?.completedAt ? { completedAt: completedAt ?? was?.completedAt } : {}), ...(follows ? { next: follows } : {}),
    };
    // A turn still checking the task answers too late: the record is no longer thinking.
    Object.assign(record, {
      title: task.text, short: shortenTask(task.text).short, status: 'proposed', proposal: made, updatedAt: at,
      card: { proofs: [proof, ...(record.card?.proofs ?? []).filter((one) => sameWords(one) !== key)], foundAt: record.card?.foundAt ?? at, said },
    } satisfies Partial<LateCheckRecord>);
    delete record.error;
    return made;
  }, now);
  return { ok: true, text: `“${shortenTask(task.text).short}”: ${cardAskText(proposal)}` };
}

/**
 * The checks the page shows. A "looks done" card is left out once its task is no longer open (finished, let go, removed
 * or merged into another), and while he is already telling OpenClaw when he finished it.
 */
export function shownLateChecks(now = new Date()): LateCheckRecord[] {
  const records = readVisibleLateChecks(now);
  if (!records.some((record) => record.card && isOpenLate(record))) return records;
  const open = new Set(openTaskRefs().map((ref) => ref.task.id));
  const telling = new Set(readOpenProposals(now).map((one) => one.taskId));
  return records.filter((record) => !record.card || !isOpenLate(record) || (open.has(record.taskId) && !telling.has(record.taskId)));
}
