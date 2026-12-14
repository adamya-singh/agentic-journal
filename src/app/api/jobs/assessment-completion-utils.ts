import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { epoch, type Milestone } from '@/lib/job-overview';
import { jobsDataDir } from '@/lib/backend-data';
import { readJobApplicationsStore } from './application-store-utils';
import { currentAssessment } from './assessment-task-utils';
import { readExtras, saveJson, tryOverviewLockSync } from './overview/store';
import { readCompletedTaskIndex } from '../tasks/today/today-store-utils';

const METADATA = 'overview-metadata.json';
const active = (list: Milestone[]) => list.filter((m) => !list.some((n) => n.supersedes === m.id));

/** Most completed tasks are not OA tasks; a text search spares parsing the whole applications store. */
function namedInApplications(taskId: string): boolean {
  const file = path.join(jobsDataDir(), 'applications.json');
  return fs.existsSync(file) && fs.readFileSync(file, 'utf-8').includes(taskId);
}

/**
 * Completing an OA's journal task is the record that the assessment was taken: every application
 * that task belongs to gets an "assessment completed" milestone at the time the task was finished.
 * Nothing is added where an assessment milestone already covers the current invitation (recorded
 * by hand, or a pass/fail). With no taskId every OA task is checked, which is how completions made
 * outside the app (the CLI writes the task files itself) and older ones are caught.
 * Returns how many milestones were added.
 */
export function recordAssessmentCompletions(taskId?: string): number {
  if (taskId && !namedInApplications(taskId)) return 0;
  const completed = readCompletedTaskIndex().tasks;
  const due = Object.values(readJobApplicationsStore().applications).flatMap((application) => {
    const id = application.assessmentTask?.taskId;
    const completedAt = id && (!taskId || id === taskId) ? completed[id]?.completedAt : undefined;
    if (!id || !completedAt || epoch(completedAt) === undefined) return [];
    const invitedAt = epoch(currentAssessment(application).invitation?.receivedAt) ?? -Infinity;
    return [{ listingId: application.listingId, taskId: id, completedAt, invitedAt }];
  });
  if (!due.length) return 0;
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    let added = 0;
    for (const item of due) {
      const list = data.milestones[item.listingId] ?? [];
      const covered = active(list).some((m) =>
        (m.source === 'task' && m.taskId === item.taskId) ||
        (m.kind.startsWith('assessment-') && (epoch(m.occurredAt) ?? -Infinity) >= item.invitedAt));
      if (covered) continue;
      list.push({
        id: randomUUID(),
        kind: 'assessment-completed',
        occurredAt: item.completedAt,
        createdAt: new Date().toISOString(),
        source: 'task',
        taskId: item.taskId,
        note: '',
      });
      data.milestones[item.listingId] = list;
      added += 1;
    }
    if (added) saveJson(METADATA, data);
    return added;
  }) ?? 0;
}

/**
 * The OA task was un-completed: the milestone its completion recorded goes too. Milestones recorded
 * by hand stay, and so does one that has since been corrected. A meeting step's "interview scheduled"
 * milestone stays: reopening the step does not unbook it. Returns how many were removed.
 */
export function withdrawAssessmentCompletion(taskId: string): number {
  if (!namedInApplications(taskId)) return 0;
  return tryOverviewLockSync('overview-metadata', () => {
    const data = readExtras();
    let removed = 0;
    for (const [listingId, list] of Object.entries(data.milestones)) {
      const kept = list.filter((m) =>
        !(m.source === 'task' && m.taskId === taskId && m.kind !== 'interview-scheduled' && !list.some((n) => n.supersedes === m.id)));
      removed += list.length - kept.length;
      data.milestones[listingId] = kept;
    }
    if (removed) saveJson(METADATA, data);
    return removed;
  }) ?? 0;
}
