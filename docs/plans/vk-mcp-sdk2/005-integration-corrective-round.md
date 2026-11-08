# 005: Integration corrective round

## Context

Whole-plan integration review findings (merged, judged): lockfile prettier churn (REGRESSION, two reviewers), release-gate version equality broken by the mcp-only bump (REGRESSION), JSON-RPC error code `23` leaking from timed-out resource reads (NOVEL, reproduced), cutover-notes defects (rollback tag ordering, `mcp-name` rule scope, missing Hermes reconnection check), timeout wiring uncovered by tests (FIX-DEBT), and `@modelcontextprotocol/core` declared but unimported. Architect rulings: workspace-wide 4.4.0 bump (the repo's version-equality gate is dispositive); drop `core`; add `VK_API_TIMEOUT_MS` env override so the black-hole test stays fast.

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- Requirements at `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.
- No compose, Traefik, or auth changes; theBox deploy out of scope.
- No em dash character in any written text, including code comments and commit messages.
- Plan dir `docs/plans/vk-mcp-sdk2/`; VK project `veritas-kanban-a0z0QD`, sprint `vk-mcp-sdk2-hW3YMt`.

Routing category: STANDARD

## Objective

Close the integration findings: restore the release gate, restore the lockfile format, map timeout errors on resource paths to protocol codes, cover the timeout seam, correct the cutover notes, and drop the unused dependency.

## Scope

- R1. Versions: bump `version` to `4.4.0` in the root `package.json`, `shared/package.json`, `server/package.json`, `web/package.json`, `cli/package.json` (`mcp/package.json` is already 4.4.0). `node scripts/validate-release.mjs` must pass afterwards. Add a `## [Unreleased]` entry to `CHANGELOG.md` matching the file's existing style: the MCP server speaks protocol 2026-07-28 modern-only (SDK v2, supergateway 4.2.1), VK API calls bounded at 30s, unknown-tool/missing-resource errors now `-32602`.
- R2. Lockfile hygiene: create `.prettierignore` at the repo root containing `pnpm-lock.yaml`; then regenerate the lockfile in pnpm's native format with `pnpm install --lockfile-only` (semantic content must be unchanged: same importers, packages, snapshots apart from R5's dependency drop). `prettier --check pnpm-lock.yaml` must pass (the ignore makes it a no-op) and lint-staged's prettier hook must leave it untouched on commit.
- R3. Resource error mapping, `mcp/src/index.ts`: the three resource-path VK call sites (`resources/list` with its `kanban://tasks` and `kanban://tasks/active` branches, and the task branch of `resources/read`) must not let non-protocol errors reach the SDK raw: wrap them so any thrown error that is not already a v2 protocol error (e.g. `ResourceNotFoundError` or `ProtocolError`) is rethrown as `new ProtocolError(<INTERNAL_ERROR>, <original message>)`, so a timed-out VK call surfaces `-32603` instead of the `DOMException` code `23`. Keep the existing not-found and unknown-URI behavior untouched.
- R4. Timeout seam coverage and configurability:
  - `mcp/src/utils/api.ts`: derive the timeout from the environment: `const VK_API_TIMEOUT_MS = Number(process.env.VK_API_TIMEOUT_MS) || 30_000;` (same exported constant name as today).
  - `mcp/src/__tests__/protocol-negotiation.test.ts`: add a black-hole test: a `net.createServer` that accepts connections and never responds on an ephemeral port, child env `VK_API_URL` pointed at it and `VK_API_TIMEOUT_MS=2000`; `resources/read` of `kanban://task/x` must return a JSON-RPC protocol error with code `-32603` (explicitly not `23`) and complete well inside the suite's 15s timeout. Reword the overstated comment near line 293 (connection-refusal bounds immediately; the hang path is what this new test pins).
  - `mcp/src/__tests__/api-timeout.test.ts`: add a test that stubs global `fetch` and calls the exported `api` from `../utils/api.js` directly, asserting the captured `init.signal` is an `AbortSignal` (so removing the timeout wiring from `utils/api.ts` fails a test); same for `get_memory_summary` via `../tools/summary.js` (assert its fetch init carries an `AbortSignal`).
- R5. Cutover notes, `docs/plans/vk-mcp-sdk2/cutover-notes.md`:
  - Move the `docker tag veritas-kanban:homelab veritas-kanban:pre-sdk2` safeguard from Rollback into the pre-cutover checklist; in Rollback, replace it with the restore form: `docker tag veritas-kanban:pre-sdk2 veritas-kanban:homelab`, then `docker compose up -d veritas-kanban vk-mcp` (explicitly without `--build`).
  - Correct the binding-header rule: `mcp-name` is required for `tools/call` (the tool name) and for `resources/read` (the URI), per supergateway 4.2.1's `NAME_FIELDS` mapping.
  - Add an explicit post-cutover Hermes step: after restarting the gateway, confirm reconnection (journalctl line showing the MCP connect and tool count, or one real tool call), and name Hermes reconnection failure as an explicit rollback trigger.
- R6. Dependency drop: remove `@modelcontextprotocol/core` from `mcp/package.json` (nothing in `mcp/src` or `mcp/scripts` imports it; `server` depends on core transitively). `grep -rn "@modelcontextprotocol/core" mcp/src mcp/scripts mcp/package.json` must show only the removal-free state (no import hits).
- R7. Formatting: run `prettier --write mcp/scripts/verify-chain.mjs` once so repo-wide `prettier --check` passes (lint-staged globs do not cover `.mjs`).

## Files

- Modify: `package.json`, `shared/package.json`, `server/package.json`, `web/package.json`, `cli/package.json`, `CHANGELOG.md`, `pnpm-lock.yaml`, `mcp/src/index.ts`, `mcp/src/utils/api.ts`, `mcp/src/__tests__/api-timeout.test.ts`, `mcp/src/__tests__/protocol-negotiation.test.ts`, `docs/plans/vk-mcp-sdk2/cutover-notes.md`, `mcp/scripts/verify-chain.mjs` (formatting only)
- Create: `.prettierignore`
- Modify: `mcp/package.json` (dependency drop)

## Interfaces

- Consumes: the committed state of Tasks 002-004 (`d00e8d13`, `f20a57b7`, `1b5d389b`).
- Produces: release-gate-green tree; protocol-correct resource error codes; cutover notes matching the shipped artifacts. Consumed by the pre-E reconciliation and the validator.

## Patterns to follow

- Mirror the existing `ResourceNotFoundError`/`ProtocolError` usage in `mcp/src/index.ts`; match `CHANGELOG.md`'s current heading style; keep the test style of the two suites being touched.

## Test scenarios

- Happy path: `node scripts/validate-release.mjs` passes; full mcp suite green including the new black-hole and signal-assertion tests (throwaway VK instance for live suites, as established).
- Error paths: hung-VK resource read returns `-32603` (not `23`) within bound (seam: spawned child against a never-responding listener; the closed-port seam used before cannot see this class).
- Integration: `pnpm install --frozen-lockfile` succeeds on the regenerated lockfile; `prettier --check` clean repo-wide.

## Unchanged invariants

- Tool modules, tool surface, negotiation behavior, cache hints, Dockerfile pin, deployment shape.

## Skills to use

- `verification-before-completion` (required)

## Non-goals / Later

- No new features beyond the named fixes; no client config changes; no compose or auth work.

## Deferred questions

- None: the version-policy and core-drop calls are recorded as architect rulings in the VK audit; Marco can override either at Phase F.
