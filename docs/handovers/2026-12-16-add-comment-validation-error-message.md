# Handover: add-comment-validation-error-message

From: parent `@architect` session `ses_d85c80236ffeICqMYDU01eQC30` (agents-dev worktree `vk-comment-safety`, 2026-12-16).
To: receiving session in `/home/server/dev/veritas-kanban`, titled `[vk-comment-validation/consumer]`.
Ticket: VK `task_20261216_aw1vQZ` (consumer ticket).

## Goal

Make the MCP `add_comment` tool reject comment text over 2000 characters with a
field-specific validation error naming the field and the length limit, instead
of forwarding the request to the REST API and surfacing the API validation
failure. Provide a mocked-API regression test proving 2000 characters are
accepted and 2001 characters are rejected with field and length detail, using
no real tasks.

## Verified facts

1. Server cap, verbatim: `text: z.string().min(1).max(2000),` at
   `server/src/routes/task-comments.ts:18` (inside `addCommentSchema`,
   `z.object({` at lines 16-19).
2. MCP schema lacks a length check, verbatim lines 7-11 of
   `mcp/src/tools/comments.ts`: `const AddCommentSchema = z.object({` /
   `taskId: z.string().min(1),` / `text: z.string().min(1),` /
   `agent: z.string().optional(),` / `});`. The handler calls the API at lines
   85-88: `const task = await api<Task>(`/api/tasks/${taskId}/comments`, {` /
   `method: 'POST',` / `body: JSON.stringify({ author, text }),` / `});`.
3. Measured on 2026-11-18: 1900 and 1999 character comment texts passed the
   server cap; 2043 and 2200 character texts failed (server validation error).
4. An unsafe cleanup during that measurement deleted two real comments (the
   probe evidence); those two comments were restored.
5. `add_comment` returns the full task JSON, verbatim at
   `mcp/src/tools/comments.ts:90-95`: `return {` / `content: [` / `{` /
   `type: 'text',` /
   `text: `Comment added to task ${taskId}\n${JSON.stringify(decodeTaskText(task), null, 2)}`,` /
   `},`. Cleanup must therefore compare pre/post comment-ID lists and delete
   only the exact new comment ID, never an ID selected from the full task JSON.
6. The MCP has an existing test directory `mcp/src/__tests__/` using vitest
   (for example `task-tools.test.ts` imports `{ describe, it, expect }` from
   `vitest`); the root `package.json` has `"test": "vitest run"`. Existing test
   files in that directory are live-server integration tests, so the new test
   must mock the api module (no real tasks). No comments tool test exists yet
   as of this brief.

## Marco's constraints (verbatim)

- "keep VK add_comment text under 2000 characters and split longer reports into two comments; never probe real tasks or real user comments, use a scratch task; for any cleanup, compute pre/post comment-ID differences and delete only the exact new comment ID, never an ID selected from full task JSON."
- "Request a field-specific validation error for >2000 text, with candidate file mcp/src/tools/comments.ts and a mocked-API regression test (2000 accepted, 2001 rejected with field/length detail, no real tasks)."
- Global rules unchanged: never auto-commit (ask Marco); never read secrets; no live VK calls or real comments or real tasks for verification; do not probe the live API from the tests.

## Current status

- Parent session added the VK comment safety rule to `global/AGENTS.md`
  (`## Production safety`) and the structural test
  `tests/structural/test_vk_comment_safety.py` in agents-dev.
- No code change has been made in `veritas-kanban`.
- This brief is written in the veritas-kanban primary checkout and is untracked;
  the receiving session commits it on its first turn (see First turn).
- Written as an async handover on 2026-12-16; the parent launches it on
  2026-12-30 at Marco's request.
- Re-checked 2026-12-30 on `homelab` (`dd25d56f`):
  `mcp/src/tools/comments.ts:9` still reads `text: z.string().min(1),`, so the
  work is still open.
- From agents-dev `AGENTS.md`, verbatim: "MCP served by the `vk-mcp` container
  built from the fork (`deploy/veritas-kanban/`)". A change here reaches agents
  only after that container is rebuilt from a new pin, which is agents-dev work
  and not part of this brief.

## Requested deliverable

- In `mcp/src/tools/comments.ts` (candidate, final structure yours): validate
  `add_comment` text length locally (max 2000) and reject >2000 with a
  field-specific validation error naming the field (`text`) and the length limit
  (2000), before calling the API.
- Add a regression test under `mcp/src/__tests__/` that mocks the API:
  - 2000 characters accepted (API called once, success returned);
  - 2001 characters rejected with field and length detail, and the API not
    called;
  - no real tasks, no live VK requests.
- Run the mcp tests/build and report results.
- Commit on the `homelab` branch per repo conventions after Marco's confirmation.

## Report-back

Parent session `ses_d85c80236ffeICqMYDU01eQC30`; consumer ticket
`task_20261216_aw1vQZ`; brief
`/home/server/dev/veritas-kanban/docs/handovers/2026-12-16-add-comment-validation-error-message.md`.
Record the invoker on your first turn with `family_link({ invoker: "ses_d85c80236ffeICqMYDU01eQC30", key: "vk-comment-validation", role: "consumer" })`.
Post your outcome as a comment on `task_20261216_aw1vQZ` (and notify the parent
via `family_notify`), naming the changed files, the validation error shape, and
test output.

## Key/role

`[vk-comment-validation/consumer]`

## Opening

`C1`

## First turn

Variant `plan-only`: "agent architect; runs in the target root named in the brief (the primary checkout of the repo that owns the work, or the plan worktree when the brief continues an existing plan); reads the brief and what it points to; classifies the tier; replies with understanding, options and a recommendation, the exact files it would change, the test plan, and the questions Marco must answer; no edits, no subagent delegation, no VK, Deck or Trilium writes, no commits beyond the incoming-brief commit per Brief commits; no `question` calls; ends the turn and waits for Marco; the reply ends with the fixed block below."

The target root is `/home/server/dev/veritas-kanban`; its integration branch is
`homelab`. This turn posts no ticket comment; the outcome comment named under
Report-back comes after Marco's approval.

1. Call `family_link({ invoker: "ses_d85c80236ffeICqMYDU01eQC30", key: "vk-comment-validation", role: "consumer" })`.
2. Commit this brief on the veritas-kanban integration branch `homelab` per the
   `cross-project-routing` Brief commits rule: stage the brief alone
   (`git add /home/server/dev/veritas-kanban/docs/handovers/2026-12-16-add-comment-validation-error-message.md`)
   and commit only that path with `git commit -- <brief path>` while on
   `homelab`. Use the title
   `docs(handovers): receive add-comment-validation-error-message brief (vk-comment-validation)`
   and a body naming the brief path, the family
   `[vk-comment-validation/consumer]` with parent session
   `ses_d85c80236ffeICqMYDU01eQC30`, and the receipt. If the checkout is not on
   `homelab`, skip the commit and say so in the reply.
3. First reply uses Opening `C1`: "Picked up <topic>: <problem in one line>. Next
   I map <areas> and come back with options, a recommendation and the exact
   files I would change; no edits before your approval." For this brief, the C1
   line describes tightening the MCP add_comment length validation so >2000 text
   returns a field-specific error. Then end the turn with the fixed block:

```
HANDOVER READY
Summary: <one line>
Questions: <list or none>
```
