#!/bin/bash
# Claude Code PreToolUse hook (Bash). Stops a commit in this repository until its message says which
# result test covers the change, or that Adamya was asked and said no. The rule is in AGENTS.md.
#
# Lets a commit through when its message has a line:
#   Result-Test: <area.name>[, <area.name>...]     names from results/list.md
#   Result-Test: none - <why>                       he was asked and said no, or told you not to ask
# Says nothing (lets the call through) for every other command and every other repository.

input=$(cat)
cmd=$(jq -r '.tool_input.command // ""' <<<"$input" 2>/dev/null) || exit 0
cwd=$(jq -r '.cwd // ""' <<<"$input" 2>/dev/null)

# Only `git commit` (also `git -C <dir> commit`, `git -c k=v commit`).
grep -Eq '(^|[^[:alnum:]_./-])git([[:space:]]+(-[Cc][[:space:]]+[^[:space:]]+|--?[[:alnum:]-]+(=[^[:space:]]+)?))*[[:space:]]+commit([[:space:]]|$)' <<<"$cmd" || exit 0

# Which repository the commit lands in: `git -C <dir>` if given, else where the command runs.
dir=$(grep -Eo 'git[[:space:]]+-C[[:space:]]+[^[:space:]]+' <<<"$cmd" | head -1 | sed -E 's/^git[[:space:]]+-C[[:space:]]+//; s/^["'\'']//; s/["'\'']$//')
dir=${dir:-${cwd:-$PWD}}
here=$(cd "$(dirname "$0")" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || exit 0
there=$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || exit 0
[ "$here" = "$there" ] || exit 0

# The message: the command text itself, a -F file, or (when the old message is kept) the last commit's.
text=$cmd
file=$(grep -Eo '(-F|--file)[[:space:]=]+[^[:space:]]+' <<<"$cmd" | head -1 | sed -E 's/^(-F|--file)[[:space:]=]+//')
[ -n "$file" ] && [ -f "$dir/$file" ] && text+=$'\n'$(cat "$dir/$file")
[ -n "$file" ] && [ -f "$file" ] && text+=$'\n'$(cat "$file")
grep -Eq -- '--no-edit|--reuse-message|[[:space:]]-C[[:space:]]+[^[:space:]]+[[:space:]]*$' <<<"$cmd" && text+=$'\n'$(git -C "$dir" log -1 --format=%B 2>/dev/null)

deny() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

line=$(grep -Eio 'Result-Test:.*' <<<"$text" | head -1)
if [ -z "$line" ]; then
  deny "This commit has no Result-Test line. Rule (AGENTS.md): before a commit in the Agentic Journal, ask Adamya \"Do you want to add a result test for this?\" and say in one line what the test would check. If yes: add the result to results/list.md, write its check, prove it both ways, then commit with 'Result-Test: <area.name>' in the message. If no: commit with 'Result-Test: none - <why>'. If you are a subagent, do not ask him: use the line your brief gives, or stop and report to the agent that started you. If this commit is for another repository, run it as 'git -C <that repository> commit'."
fi

value=$(sed -E 's/^[Rr]esult-[Tt]est:[[:space:]]*//' <<<"$line")
if grep -Eiq '^none' <<<"$value"; then
  grep -Eiq '^none[[:space:]]*[-:(][[:space:]]*[[:alnum:]]' <<<"$value" || deny "'Result-Test: none' needs the reason after it, for example 'Result-Test: none - he said no' (AGENTS.md)."
  exit 0
fi

# Every named result must be on the list.
names=$(grep -Eo '[a-z]+\.[a-z0-9-]+' <<<"$value")
[ -n "$names" ] || deny "The Result-Test line names no result. Write 'Result-Test: <area.name>' with names from results/list.md, or 'Result-Test: none - <why>'."
list="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)/results/list.md"
[ -f "$list" ] || exit 0
missing=""
for name in $names; do
  grep -Fq -- "- \`$name\`" "$list" || missing+=" $name"
done
[ -z "$missing" ] || deny "Result-Test names results that are not in results/list.md:$missing. Add them to the list (and their checks) first, or fix the names."
exit 0
