# 003: Protocol tests and live-chain verification

## Context

Requirements: `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md` (Must-handle behaviors). Task 002 produced the migrated server (`mcp/dist/index.js`, `serveStdio` entry) and its posture verdict source. No protocol-level coverage exists today: the six existing suites are handler-level (four against a live VK server at `localhost:3001`, the existing convention of `mcp/src/__tests__/task-tools.test.ts`), and nothing spawns the server over a transport.

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- Requirements at `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.
- Modern-only posture per Task 001/002 verdict (`reject`, else `serve`).
- supergateway 4.2.1; no compose, Traefik, or auth changes; theBox deploy out of scope.
- Workspace deps via pnpm.
- No em dash character in any written text, including code comments and commit messages.
- Plan dir `docs/plans/vk-mcp-sdk2/`; VK project `veritas-kanban-a0z0QD`, sprint `vk-mcp-sdk2-hW3YMt`.

Routing category: STANDARD

## Objective

Add protocol-layer coverage for the migrated server and verify the full deployed chain (supergateway 4.2.1 in front of the built child) against real VK data, producing the evidence Task 004's cutover notes reference.

## Scope

- R1. Create `mcp/src/__tests__/protocol-negotiation.test.ts`: spawn `mcp/dist/index.js` as a child process, speak newline-delimited JSON-RPC over its stdio. The modern opening is `server/discover` with `params._meta` carrying `io.modelcontextprotocol/protocolVersion: "2026-07-28"` and `io.modelcontextprotocol/clientCapabilities: {}`. Assertions:
  - Discover succeeds and its supported versions include `2026-07-28` (record the full DiscoverResult shape in the report).
  - Posture-consistent initialize assertion: under `reject`, an `initialize` offering `2025-11-25` errors with `-32022` or `-32601`; under `serve`, the initialize opening succeeds as a legacy-era connection and a fresh modern opening still negotiates modern.
  - `tools/list` in the modern era carries `ttlMs` and `cacheScope`, with a non-empty tools array.
  - Unknown tool `tools/call` errors `-32602`; `resources/read` of `kanban://task/does-not-exist` errors `-32602`.
  - VK independence: a second server instance with `VK_API_URL=http://127.0.0.1:1` still answers discover and tools/list; one `tools/call` fails fast as `isError` within the 30s bound (assert wall clock under 31s).
  - Envelope characterization on stdio: a `tools/list` without `_meta`; pin the observed behavior (spec expects `-32602` acceptance of it is also acceptable), and record which it is.
- R2. Live-chain verification through the gateway, recorded as a runnable script `mcp/scripts/verify-chain.mjs` plus its output in the report. Requires the local VK server at `localhost:3001` and the environment the existing live suites already use. Boot `npx -y supergateway@4.2.1 --stdio "node mcp/dist/index.js" --outputTransport streamableHttp --port 8112 --streamableHttpPath /local/mcp --healthEndpoint /healthz`, then raw `fetch` POSTs: discover, `tools/list` (hints present), `tools/call` of `list_tasks` returning real tasks with `resultType: "complete"` in the raw body, posture-consistent legacy `initialize` result, `GET /healthz` ok.

Two facts from the Task 001 probe bind this script: every 2026-07-28 POST must carry the binding headers the gateway enforces itself (`mcp-protocol-version: 2026-07-28`, plus `mcp-method`, and `mcp-name` for `tools/call`; without them supergateway rejects with `400 -32020` before the child is reached), and responses may be plain JSON bodies or SSE `data:` frames with HTTP 200 (the `-32022` rejection arrived that way), so the script parses both shapes.

- R3. Re-run all six existing suites plus the new one: `pnpm --filter @veritas-kanban/mcp exec vitest run` green on the final tree.

Production-code changes are out of scope for this task: if R1/R2 surface a Task 002 defect, report it back (NEEDS_CONTEXT or DONE_WITH_CONCERNS) instead of patching silently.

## Files

- Create: `mcp/src/__tests__/protocol-negotiation.test.ts`, `mcp/scripts/verify-chain.mjs`
- Test: `pnpm --filter @veritas-kanban/mcp exec vitest run`

## Interfaces

- Consumes: Task 002's `mcp/dist/index.js` (serveStdio entry), the posture verdict, and the live VK convention (`localhost:3001` plus the ambient key environment).
- Produces: the protocol suite (name: `protocol-negotiation.test.ts`) and the chain evidence (discover result, hints, `resultType`, rejection code) consumed by Task 004's cutover notes.

## Patterns to follow

- Mirror the assertion style of `mcp/src/__tests__/decode.test.ts` (server-free discipline does not apply here; this suite is the protocol layer) and the live-server conventions of `task-tools.test.ts`.

## Test scenarios

- Happy path: modern negotiation end-to-end over real stdio; gateway chain with real VK data (seam: spawned child stdio and raw gateway POSTs; these are the only seams that see wire behavior, handler tests cannot).
- Edge cases: envelope-less request characterization; VK API unreachable during negotiation and during a call (seam: spawned child with a closed-port `VK_API_URL`).
- Error paths: unknown tool `-32602`, missing resource `-32602`, legacy initialize posture-consistent result (seam: spawned child and gateway POSTs).

## Skills to use

- `verification-before-completion` (required)

## Non-goals / Later

- No production-code changes; no compose or Dockerfile work (Task 004); no deploy.

## Deferred questions

- Local VK availability for the live chain. Working assumption: `localhost:3001` plus the ambient key environment already serve the existing live suites. CHANGE IF: unreachable; start a throwaway VK server from the repo with a temp data dir (auth off) and say so in the report, or report BLOCKED.
- Exact stdio rejection frame and envelope semantics. Working assumptions inherited from Task 002's deferred list; pin observed behavior and record it.

## Acceptance criteria

- New suite green; full mcp suite green; the report contains the chain probe log (commands and responses) and the recorded discover/hints/resultType/rejection evidence.
