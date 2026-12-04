// OpenClaw's workspace folder: where its working files live, and the only place a task's files are shown from
// (app/api/tasks/files). Here in lib so stores that put files there (learning cards) need not import a route's store.
import os from 'node:os';
import path from 'node:path';

export function workspaceRoot(): string {
  return process.env.OPENCLAW_WORKSPACE_DIR || path.join(os.homedir(), '.openclaw', 'workspace');
}
