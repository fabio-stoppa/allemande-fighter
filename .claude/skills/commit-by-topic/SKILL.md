---
name: commit-by-topic
description: Split a large working tree with interleaved changes into several topic commits (including splitting hunks of one file across commits) without interactive git. Use when asked to "commit everything by topic".
---

# Commit by topic

The user's preferences: topic commits, **no Co-Authored-By trailers**, work on a branch, then
fast-forward `main` and delete the branch.

## Steps

1. `git status --short`, `git diff --stat`. Then `git diff -U0 <file> | grep '^@@'` for files that mix topics.
   Don't dump whole diffs of the big scene files: hunk headers plus a grep for `^\+.*(//|/\*\*)` are enough to classify.
2. Plan the commits: a list of whole files plus hunk indices for the mixed files. Watch for dependencies, for example a call site
   in one hunk that needs a definition in another hunk of the same file.
3. `git switch -c <branch>`, then `git reset -q <base>` (unstages everything, including staged renames).
4. For each commit: `git add <whole files>`. For mixed files:
   `python3 .claude/skills/commit-by-topic/stage_hunks.py <base> <file> 0,2,5`
   **The indices are cumulative and always relative to `<base>`**: a later commit must list the earlier
   hunks too (e.g. commit 1 `2`, commit 2 `1,2,5`). The script stages the base version with those hunks applied,
   by line coordinates. That is exact, unlike `git apply --unidiff-zero`, which misplaces hunks.
   To split inside a single hunk, write the intermediate file yourself and stage it with
   `git update-index --cacheinfo 100644,$(git hash-object -w FILE),path`.
5. Check each commit: `git show --stat HEAD`, and `git show HEAD -- <mixed file> | grep '^[-+]'`.
6. At the end, `git status` must be clean (everything committed). Optionally check every commit in a worktree:
   `git worktree add --detach <scratch>/wt HEAD`, symlink `node_modules`, then `npx tsc --noEmit` per commit.
   **Never `git add -A` in a worktree with that symlink**: remove it first, or stage paths explicitly.
   Intermediate commits often fail typecheck when scenes consume new APIs. Report this rather than hiding it.
7. `git switch main && git merge --ff-only <branch> && git branch -d <branch>`. Don't push unless asked.

zsh doesn't word-split `$VAR` commands. Use a shell function (`st(){ python3 …; }`), not `ST="python3 …"`.
