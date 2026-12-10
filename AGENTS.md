# Agentic Journal: rules for coding agents

## Result tests define this app

`results/list.md` is the list of what the Journal must do for Adamya, one plain sentence per result.
Each result has a check that tests the end result at the level he uses the app, never an intermediate step.
This is how the app stays verifiable while agents write it.

**Before every commit, ask him: "Do you want to add a result test for this?"**
Say in one line what the test would check. Ask every time, also when you think the answer is no.
Ask before the commit, so before any push or deploy too.

- **Yes** (the usual answer): write the result in his words in `results/list.md` (`- \`area.name\` sentence`),
  write its check, prove it both ways (it passes on the working app and fails when the result is broken),
  run it, then commit. The commit message carries `Result-Test: area.name` (several: comma separated).
- **No**: commit with `Result-Test: none - <why>`.
- A change to a result that is already on the list: update its sentence and check instead of adding one.
- Subagents do not ask him. The agent that briefs them asks first and gives them the line to use.

A Claude Code hook (`.claude/hooks/result-test-gate.sh`) refuses a commit whose message has no
`Result-Test:` line, or names a result that is not on the list.

Kinds of check and how to run them:

- **App** (`results/app/<area.name>.ts`): no model, only through the doors a user or the agent has. `npm run results:test <name>`
- **Agent** (`results/agent/<name>.ts`): a real OpenClaw run in a fenced copy. `npm run results:agent <name>`
- **Live** (`results/live/*.ts`): read-only checks on production every 5 minutes.
- Report: `npm run results`; one result's runs over time: `npm run results -- --history area.name` (saved runs go to
  `<data>/results/history.jsonl`). One test Journal at a time; no dev server and no `next build` for tests.
