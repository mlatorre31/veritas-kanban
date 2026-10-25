# Handover: vk-archive-tools (provider half)

From: `@architect` session `ses_e92153291ffeBVCF7Pq6qe0PzE` ("[cross-project-work/provider] spanning-feature", rooted at `~/dev/projects/agents-dev`), acting as the consumer side of a two-repo pair, 2026-10-24.
To: `@architect` session rooted at `~/dev/veritas-kanban`, titled `[vk-archive-tools/provider] vk-archive-tools`.
Ticket: VK `task_20261024_hqmBAx` (project id `veritas-kanban-a0z0QD`, labelled `veritas-kanban`).

## Goal

Ship, as the provider half of feature `vk-archive-tools`, MCP capabilities in this fork so agents can list archived VK tasks, read one archived task with its comments, and restore one; publish on `homelab` and push to `fork/homelab`. Roles: provider = this repo (it does not depend on agents-dev); consumer = agents-dev, which re-pins its deploy to the SHA you ship. Provider first: the consumer plan is written against your Phase F handover.

## Verified facts

1. `git -C ~/dev/veritas-kanban` on 2026-10-24: remotes "fork https://github.com/mlatorre31/veritas-kanban.git" and "origin https://github.com/BradGroux/veritas-kanban.git"; branches "\* homelab 2c5fc341 docs(server): correct the escape-set comment in sanitize.ts" and "main 179b1b70 [origin/main: en retard de 964]"; `branch -r --contains 2c5fc341` returns "fork/homelab"; working tree clean.
2. "context: https://github.com/mlatorre31/veritas-kanban.git#2c5fc341f3023840b77f2798f86a7df7e31af0f2" (`~/dev/projects/agents-dev/deploy/veritas-kanban/docker-compose.yml:26`); "Fix deployed 2026-10-15 (fork homelab 2c5fc341, image 157f8b7d21ad)." (VK comment on `task_20261013_s6cDCf`).
3. "Marco is far behind upstream VK and does not need new upstream features, so: own a pinned fork, build server and MCP from the same ref, and serve the MCP centrally." (VK `task_20261013_s6cDCf` description, decided 2026-10-13)
4. The live MCP exposes 36 tools; the only archive-related ones are `archive_task` and `get_archive_suggestions` (agent-side tool catalog, 2026-10-24). `get_task` on an archived id returns "Task not found: task_20261024_Z9hCkU" (observed right after `archive_task`, 2026-10-24). Marco sees archived tasks with a restore button in the web UI.
5. In the upstream reference clone `~/dev/projects/agents-dev/references/veritas-kanban` (not this fork; line numbers here may differ): the MCP `archive_task` calls "/api/tasks/${task.id}/archive" (`mcp/src/tools/tasks.ts:291`); the server has "// POST /api/tasks/:id/restore - Restore task from archive" (`server/src/routes/task-archive.ts:184`) among 7 routes in that file; "// Update status (restoreTask sets status to 'done', so we need to correct it)" (`server/src/services/migration-service.ts:79`).
6. "the MCP decodeEntities (unchanged) makes agent reads a perfect round trip" (VK comment on `task_20261013_s6cDCf`, 2026-10-15).
7. The consumer documents the tool count: "Tools discovered: 36" (`~/dev/projects/agents-dev/deploy/veritas-kanban/README.md:164`).

## Marco's constraints (verbatim)

- "Could we first check if there is an issue with veritas-kanban ? In the webui I see the archived item with a restore button. Maybe, we need to finetune the mcp ?"
- "If we can retrieve archive, then done is not necessary anymore."
- "regarding B, first we need to remember how we implement VK because in a past sessions we deceided to stop tracking upstream so only local version exists (no push to my github, probably later will be in forjego)"
- Publication policy, chosen 2026-10-24: "Keep GitHub until Forgejo" ("Push the MCP commits to fork/homelab and re-pin as today; no build-path change").
- Tracking, chosen 2026-10-24: "New veritas-kanban project (Recommended)".

Global rules unchanged: never auto-commit; never read secrets; never force-push; rebuilding the live containers is not this session's work.

## Current status

- Feature key `vk-archive-tools`; no umbrella. The consumer session wrote this orchestration layer and the design input below; the design is yours.
- VK: provider ticket `task_20261024_hqmBAx` in project `veritas-kanban-a0z0QD` (pass the id). No provider sprint yet: create it with the feature key in its description. Consumer: sprint `vk-archive-repin-G7VVwM` and parked first task `task_20261024_o_0Eqt` (`blocked`) in project `agents-dev-VpOYHK`.
- The integration branch is `homelab`, not `main` (fact 1). The `worktree-plan-loop` and launch helpers pick `<default>` = `main`, which here is upstream's stale branch: branch plan work from `homelab`.
- This brief is untracked in the fork tree: keep `docs/handovers/` out of commits pushed to the fork (internal paths and session ids).
- No code change has been made.

## Requested deliverable

A provider plan in this repo, then its implementation, meeting the consumer's constraints and acceptance:

- An agent can list archived tasks through the MCP, filterable at least by project, seeing id, title, project, sprint and archive time.
- An agent can read one archived task in full, including its comments, with the same verbatim fidelity as `get_task` (fact 6).
- An agent can restore one archived task through the MCP; the reply states the restored status.
- The 36 existing tools keep their names and signatures.
- Requested interface names (yours to change; report the final ones): `list_archived_tasks`, `get_archived_task`, `restore_task`.
- Shipped as commits on `homelab`, pushed to `fork/homelab` after Marco confirms the push.
- After you ship, the consumer re-pins `build.context` to your SHA, has @opspilot rebuild `veritas-kanban` and `vk-mcp`, and updates the documented tool count.

A consumer constraint you cannot honor returns as `CONSTRAINT_CONFLICT` to Marco in your Phase A (`cross-project-routing`, Spanning features).

## Report-back

Parent session `ses_e92153291ffeBVCF7Pq6qe0PzE`; ticket `task_20261024_hqmBAx`; brief `/home/server/dev/veritas-kanban/docs/handovers/2026-10-24-vk-archive-tools.md`. At your Phase F: write the consumer handover into `/home/server/dev/projects/agents-dev/docs/handovers/` with what shipped, verbatim (tool names and signatures, the pushed `homelab` SHA, any server route or behavior change, test evidence), then flip agents-dev task `task_20261024_o_0Eqt` from `blocked` to `todo` with a comment.

## First turn

Variant: `plan-only`.

| Variant     | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan-only` | agent architect; runs in the target root named in the brief (the primary checkout of the repo that owns the work, or the plan worktree when the brief continues an existing plan); reads the brief and what it points to; classifies the tier; replies with understanding, options and a recommendation, the exact files it would change, the test plan, and the questions Marco must answer; no edits, no subagent delegation, no VK, Deck or Trilium writes, no commits; no `question` calls; ends the turn and waits for Marco; the reply ends with the fixed block below. |

Target root: `~/dev/veritas-kanban` (primary checkout, on `homelab`). The reply ends with:

```
HANDOVER READY
Summary: <one line>
Questions: <list or none>
```
