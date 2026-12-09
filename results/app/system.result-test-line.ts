import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { expect, type AppCheck } from '../kit/checks';
import { readList } from '../kit/list';

// What Claude Code does before it runs a Bash command here: it runs every PreToolUse command that
// .claude/settings.json wires for Bash, with the call on stdin, and a "deny" answer (or exit 2) stops the call. The
// check feeds those very commands the call a commit would be; it never runs a git command in the Journal itself.
const REPO = path.resolve(import.meta.dirname, '../..');

type Hook = { command: string; timeoutMs: number };

/** The commands wired for PreToolUse on Bash in the repository's .claude/settings.json; none if it has none. */
function wired(): Hook[] {
  let settings: { hooks?: { PreToolUse?: { matcher?: string; hooks?: { type?: string; command?: string; timeout?: number }[] }[] } };
  try {
    settings = JSON.parse(fs.readFileSync(path.join(REPO, '.claude', 'settings.json'), 'utf-8'));
  } catch {
    return [];
  }
  const forBash = (matcher = '') => matcher === '' || matcher === '*' || new RegExp(`^(?:${matcher})$`).test('Bash');
  return (settings.hooks?.PreToolUse ?? [])
    .filter((group) => forBash(group.matcher))
    .flatMap((group) => group.hooks ?? [])
    .filter((hook) => hook.type === 'command' && typeof hook.command === 'string')
    .map((hook) => ({ command: hook.command as string, timeoutMs: (hook.timeout ?? 60) * 1000 }));
}

/** Whether Claude Code would be stopped from running `command` in `cwd`, and the reason it would be given. */
function refusal(command: string, cwd = REPO): string | null {
  const call = JSON.stringify({ session_id: 'results-check', hook_event_name: 'PreToolUse', cwd, tool_name: 'Bash', tool_input: { command } });
  for (const hook of wired()) {
    const run = spawnSync('bash', ['-c', hook.command], {
      input: call, cwd: REPO, encoding: 'utf-8', timeout: hook.timeoutMs, env: { ...process.env, CLAUDE_PROJECT_DIR: REPO },
    });
    if (run.status === 2) return run.stderr.trim() || 'exit 2';
    try {
      const answer = JSON.parse(run.stdout.trim());
      if (answer?.hookSpecificOutput?.permissionDecision === 'deny') return String(answer.hookSpecificOutput.permissionDecisionReason ?? 'deny');
    } catch {
      // Not JSON: the call goes through.
    }
  }
  return null;
}

function refused(command: string, broken: string, cwd?: string) {
  expect(refusal(command, cwd) !== null, `${broken} (\`${command}\` was let through).`);
}

function allowed(command: string, broken: string, cwd?: string) {
  const why = refusal(command, cwd);
  expect(why === null, `${broken} (\`${command}\` was refused: ${why?.slice(0, 160)}).`);
}

export default {
  result: 'system.result-test-line',
  ways: {
    async 'a commit with no Result-Test line'() {
      for (const command of ['git commit -m "Fix the quick-add save button"', 'git add -A && git commit -m "Fix the quick-add save button"']) {
        refused(command, 'Claude Code could commit to the Journal without saying which result covers the change');
      }
    },
    async 'a commit that names a listed result, a result not on the list, or says none'() {
      const listed = readList()[0].results[0].id;
      allowed(`git commit -m "$(cat <<'EOF'\nFix the quick-add save button\n\nResult-Test: ${listed}\nEOF\n)"`,
        `Claude Code was stopped from a commit that names ${listed}, a result on the list`);
      allowed('git commit -m "Fix the quick-add save button" -m "Result-Test: none - he said no"',
        'Claude Code was stopped from a commit that says he said no to a result test');
      refused('git commit -m "Fix the quick-add save button" -m "Result-Test: system.not-on-the-list"',
        'Claude Code could commit to the Journal naming a result that is not on the list');
      refused('git commit -m "Fix the quick-add save button" -m "Result-Test: none"',
        'Claude Code could commit to the Journal with "Result-Test: none" and no reason');
    },
    async 'a commit in another repository, and commands that are not a commit'() {
      const other = fs.mkdtempSync(path.join(os.tmpdir(), 'result-test-line-'));
      try {
        execFileSync('git', ['init', '-q', other]);
        allowed('git commit -m "Notes"', 'A commit in another repository was stopped', other);
        allowed(`git -C ${other} commit -m "Notes"`, 'A commit in another repository, run from the Journal, was stopped');
        allowed('git status', 'A command that is not a commit was stopped');
        allowed('git push', 'A command that is not a commit was stopped');
      } finally {
        fs.rmSync(other, { recursive: true, force: true });
      }
    },
  },
} satisfies AppCheck;
