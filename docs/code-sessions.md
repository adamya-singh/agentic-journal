# Code sessions: what the code can't tell you

Contract: `src/lib/code-agents/protocol.ts` (shapes), the routes' header comments, `bridge/sessions.ts` (bridge protocol). Tests: scripts/code-agents-*.test.ts.

## Decisions
- The Journal stores only links (tasks/code-sessions.json); transcripts stay with the agent. deploy-queue reads that file because it runs outside the hub.
- The bridge speaks the Journal's own shapes, not an imitation of Codex's app server: one translation, in the bridge, kept clear of Codex's churn.
- `own` (the default) says nothing about permissions and needs no confirming, even when it comes to full access: it is his standing choice in the agent's config. Explicit `full` needs confirmFull.
- Strict same-origin exists to stop DNS rebinding (an http page whose Origin matches its Host). It does not stop local programs. /api/tasks/progress and /workspace have no origin check by choice: the tailnet is his own devices.
- The bridge runs as its own unit, so a Journal deploy doesn't end turns. Restart it after bridge code changes (running turns end failed). Reinstall remote bridges with `scripts/install-claude-bridge.sh` and the host name.
- bridge/ has its own package.json: the SDK needs zod 4 as a peer and the Journal is on zod 3. Install there with `npm install --omit=optional` (skips the SDK's bundled claude binary).
- The Journal never starts a Codex daemon on another device, and never starts anything under WSL when CODEX_HOME is /mnt/c/… (app-server dies with "failed to initialize sqlite state runtime" and may touch the Windows Codex app's state).

## Codex (app-server 0.169) facts
- The daemon socket ~/.codex/app-server-control/*.sock speaks WebSocket, JSON-RPC without "jsonrpc". `codex app-server proxy` is a byte pipe to it.
- Turn and thread times are in seconds; item times are in ms.
- History (thread/turns/list) omits running items, declined commands and request_user_input calls. That is why links keep `answered`.
- A turn's overrides (model, approvalPolicy, sandbox) persist for later turns. The adapter compares against what thread/start or resume report.
- turn/interrupt leaves a running command alive; its item/completed can arrive about 20 s later.
- Command approvals list `availableDecisions` without acceptForSession/decline, but both are honoured.
- request_user_input exists only in Plan collaboration mode, which needs experimentalApi. request_user_input_async arrives as an agentMessage with delivery:'async'; the answer is a new turn with turnTrigger 'send_user_message_async_question'.
- On this laptop bwrap can't start (AppArmor apparmor_restrict_unprivileged_userns=1): sandboxed modes ask for every command; only full/own run unasked. The fix is a root AppArmor profile, not Journal code.
- Over ssh, use a login shell: plain ssh finds a different codex. Profiles print noise (hence the AJ-PIPE-1 marker). The Mac has no codex on PATH (ChatGPT.app copy). zsh aborts on unmatched globs (search in /bin/sh). nvm loads only from .zshrc.
- codex-types.ts is hand-written: regenerate with `codex app-server generate-ts` and diff when Codex updates.

## Claude Code (SDK 0.3.325, CLI 2.1.3xx) facts
- `claude --resume` hides sessions whose entrypoint is sdk-*. Set CLAUDE_CODE_ENTRYPOINT and strip CLAUDE_*/CLAUDECODE/ANTHROPIC_* (a desktop-app shell leaks auth through the env).
- TaskCreate/TaskUpdate are offered only with CLAUDE_CODE_ENABLE_TODO_TOOLS=1. Thinking text comes only with extraArgs thinking-display=summarized.
- Change picks by reopening the query with `resume`, not setModel/setPermissionMode (the only way into bypassPermissions).
- "Allow for session" on an edit is a setMode (acceptEdits), not a rule; keep it across reopened queries.
- A failed turn: a synthetic assistant message with `error`, then result is_error, then the iterator throws. The transcript drops the `error` flag. "No response requested." after Stop is synthetic noise.
- A Stop-interrupted tool result uses the same words as a deny: read it as failed, not declined.
- getSessionInfo without dir can lose cwd when the first transcript line is huge (read it from the transcript).
- `claude auth login --claudeai` needs no pty. It prints its URL on stdout and takes the code on stdin. BROWSER=true stops it opening a browser. Closing stdin doesn't end it; SIGTERM does.
