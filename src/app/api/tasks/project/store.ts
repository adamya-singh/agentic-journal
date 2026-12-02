import * as fs from 'fs';
import * as path from 'path';
import { tasksDataDir, writeJsonFileAtomic } from '@/lib/backend-data';
import type { TaskProject } from '@/lib/task-project';

// The projects (lib/task-project.ts), by id. Small, and read and written in one go, so OpenClaw's calls and the
// briefs can use it without waiting on a lock.
const COMMENT = 'Projects, by id: several tasks that belong together, as one ordered timeline of stops. A stop with a taskId is that task (done when it is); a stop without one is a date nobody has to do anything for. Written by POST /api/tasks/project.';

interface ProjectsFile { _comment?: string; version: 1; projects: Record<string, TaskProject> }

export const projectsFilePath = () => path.join(tasksDataDir(), 'task-projects.json');

export function readProjects(): Record<string, TaskProject> {
  try {
    const file = JSON.parse(fs.readFileSync(projectsFilePath(), 'utf-8')) as Partial<ProjectsFile>;
    return file.projects && typeof file.projects === 'object' ? file.projects : {};
  } catch {
    return {};
  }
}

export function mutateProjects<T>(run: (projects: Record<string, TaskProject>) => T): T {
  const projects = readProjects();
  const result = run(projects);
  writeJsonFileAtomic(projectsFilePath(), { _comment: COMMENT, version: 1, projects } satisfies ProjectsFile);
  return result;
}
