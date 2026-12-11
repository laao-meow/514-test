#!/usr/bin/env bash
# Stop hook: once per stop, remind Claude to update + prune CLAUDE.md
# if project files changed since CLAUDE.md was last committed.
input=$(cat)
# Already reminded in this stop cycle -> let Claude finish (prevents loops).
echo "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true' && exit 0

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

changed=""
last=$(git log -1 --format=%H -- CLAUDE.md 2>/dev/null)
if [ -n "$last" ]; then
  changed=$(git diff --name-only "$last" HEAD -- . ':(exclude)CLAUDE.md' 2>/dev/null)
fi
uncommitted=$(git status --porcelain -- . ':(exclude)CLAUDE.md' 2>/dev/null)

if [ -n "$changed" ] || [ -n "$uncommitted" ]; then
  cat <<'JSON'
{"decision":"block","reason":"Project files changed since CLAUDE.md was last updated. Before finishing: update CLAUDE.md with anything a future session needs from this session (new features, decisions, the user's preferences, current status/next step), and prune anything no longer needed (collapse finished work to one line, delete resolved troubleshooting and stale details; keep it under ~120 lines). Then commit and push it with the rest of the work. If nothing worth recording changed, make no edit and just finish."}
JSON
fi
exit 0
