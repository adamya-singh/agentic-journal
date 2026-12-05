# State across the Journal: decisions the code doesn't show

From the sweep of 2026-11-06 to 11-12; its fixes were merged on 2026-11-13.

- A journal entry marked "In Progress" fulfils the plan but leaves the task open, by design. Completing a missed plan late is allowed.
- A worker "submitted" stage is recorded before the submit is confirmed (it is the evidence); only the Simplify move waits.
- Session, chat and work sidecars are not pruned on purpose: they hold his writing, and a completed task can be un-completed.
- Unwind: dropped → finished by watching is accepted. Whether finished shows refresh for new seasons, and un-watching, still need his decision.
- Keep on disk: Unwind `wanted` and Acquisition `wanted` are different facts; do not merge them.
- Bookmark folder retention is a known trade-off (commit 2fd8e48).
- The sun's form-size ratchet only goes down; that is intended.
- Known open: two tabs editing one task's work are last-writer-wins; the Horizon Dawn timers exist only at /?hero=dawn; the Omi queue file is read for counts only; the action-card outcome `move` has no executor.
- The Next app and the Python agentic-journal CLI both write the tasks and journal JSON. They share a lock file beside each data file (`src/lib/cli-file-lock.ts` and the skill's io_utils.py); the task and journal routes still don't take it.
