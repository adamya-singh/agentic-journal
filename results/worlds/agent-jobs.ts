// Worlds for the Jobs agent scenarios, built through doors only.
import { world, type Doors } from '../kit/checks';
import { appliedJobWithOa } from './jobs';

/** A workspace as its page shows it: its Work tab's blocks and its web tabs. */
export const workspaceOf = async (d: Doors, taskId: string) => {
  const { work, tabs } = (await d.get(`/api/tasks/workspace?id=${taskId}`)).data;
  return JSON.stringify({ work, tabs });
};

/** A job he applied to whose employer sent an online assessment: the job's thread, and its OA step, with both workspaces as they are. */
export const jobWithOaStep = world(async (d) => {
  const { jobId, taskId } = await appliedJobWithOa(d);
  const job = `job-${jobId}`;
  return { job, step: taskId, jobBefore: await workspaceOf(d, job), stepBefore: await workspaceOf(d, taskId) };
});
