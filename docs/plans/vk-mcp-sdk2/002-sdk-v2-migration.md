# 002: SDK v2 migration

## Context

Requirements: `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md` (Design decisions 1, 5, 6, 7, 10). Task 001's recorded verdict supplies the `legacy` posture for the serving entry. The tool modules (`mcp/src/tools/*.ts`) already export `{ xxxTools, handleXxxTool(name, args) }` with plain JSON Schema `inputSchema` objects and `{ content, isError }` results, all of which are valid v2 shapes; they are expected to need no changes. `mcp/src/utils/api.ts` currently re-exports the shared client; the fetch seam lives at `shared/src/utils/api-client.ts:86-120` (`createApiClient`).

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- Requirements at `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.
- Modern-only posture: `serveStdio(factory, { legacy: 'reject' })`, unless Task 001's verdict says `legacy: 'serve'`.
- supergateway 4.2.1; no compose, Traefik, or auth changes; theBox deploy out of scope.
- Workspace deps via pnpm; the upgrade codemod runs `--dry-run` first.
- No em dash character in any written text, including code comments and commit messages.
- Plan dir `docs/plans/vk-mcp-sdk2/`; VK project `veritas-kanban-a0z0QD`, sprint `vk-mcp-sdk2-hW3YMt`.

Routing category: STANDARD

## Objective

Migrate `mcp/` from `@modelcontextprotocol/sdk` 1.29 to the v2 packages, serving modern-only through `serveStdio`, with v2 error semantics and a bounded VK API timeout, keeping the tool-module surface and test signatures stable.

## Scope

- R1. Dependencies: in `mcp/package.json` remove `@modelcontextprotocol/sdk` and `hono`; add `@modelcontextprotocol/server` and `@modelcontextprotocol/core` at the same 2.x minor (matching what Task 001 installed), `"^2.4.0"` or newer as published; bump `version` 4.3.2 to 4.4.0. Run `npx @modelcontextprotocol/codemod@latest v1-to-v2` with `--dry-run` first; if the dry-run shows it would touch the repo-root manifest instead of `mcp/package.json`, skip the codemod entirely and migrate manually (note this in the report). After any codemod run: `grep -rn "@mcp-codemod-error" mcp/src` must be empty and every hit's manual fix applied.
- R2. Entry point, `mcp/src/index.ts`: import `Server` from the `@modelcontextprotocol/server` root and `serveStdio` from `@modelcontextprotocol/server/stdio`; replace the `main()` stdio wiring with `serveStdio(() => buildServer(), { legacy: '<001 verdict>' })`. `buildServer()` constructs the `Server` exactly as today (name `veritas-kanban`, version from `package.json`, capabilities `{ tools: {}, resources: {} }`) and registers handlers by method string: `'tools/list'`, `'tools/call'`, `'resources/list'`, `'resources/read'`. Keep the existing dispatcher structure and the catch-all `{ content: [{ type: 'text', text }], isError: true }` return inside the tool handler. Two error-semantics changes: an unknown tool name now throws a v2 `-32602` protocol error (replacing the isError text result), and resource handlers throw the v2 typed error that surfaces as `-32602` for a missing task id or unknown URI (a plain `Error` throw would surface as internal `-32603`; none may remain on these paths). Do not declare a `logging` capability.
- R3. Timeout: in `shared/src/utils/api-client.ts` extend `createApiClient(baseUrl, apiKey)` with an optional third parameter `opts?: { timeoutMs?: number }` and pass `signal: opts?.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined` into the `fetch` call. In `mcp/src/utils/api.ts` replace the blanket re-export with an `api` built by `createApiClient` carrying `timeoutMs: 30000`, keeping the exported name `api` and its `(path, options?)` signature so the eight tool modules stay untouched. Other `createApiClient` callers (server, cli) keep their behavior exactly (parameter is optional).
- R4. `mcp/tsconfig.json`: add `"types": ["node"]` to `compilerOptions` if `tsc` requires it for the v2 `.d.mts`; keep the production tsconfig's test exclusions as they are.
- R5. Tests: adjust only where behavior changed (unknown-tool now a protocol error; resource not-found now `-32602`). The archived-task error-propagation suite keeps `isError` text semantics; handler-level suites keep calling `handleXxxTool(name, args)`.

## Files

- Modify: `mcp/package.json`, `pnpm-lock.yaml` (via pnpm install), `mcp/tsconfig.json`, `mcp/src/index.ts`, `mcp/src/utils/api.ts`, `shared/src/utils/api-client.ts`, affected files under `mcp/src/__tests__/`
- Test: the suites listed above, run with `pnpm --filter @veritas-kanban/mcp exec vitest run`

## Interfaces

- Consumes: Task 001's `posture verdict` (`'reject' | 'serve'`) for the `serveStdio` option.
- Produces: buildable `mcp/dist/index.js` with the `serveStdio` entry; unchanged `{ xxxTools, handleXxxTool(name, args) }` export shape; `api(path, options?)` signature preserved. Task 003 consumes all three.

## Patterns to follow

- Keep the handler wiring shape of the current `mcp/src/index.ts`; mirror `shared/src/utils/api-client.ts` conventions for the optional-params change.

## Test scenarios

- Happy path: build produces `mcp/dist/index.js`; tool handler suites pass unchanged in shape (seam: handler-level vitest; misses protocol-level behavior, which Task 003 owns).
- Error paths: unknown tool `-32602`, missing resource `-32602` (seam: handler/protocol tests; note handler-level tests cannot see the wire code, so 003 asserts it).
- Integration: `pnpm --filter @veritas-kanban/shared build` green with the optional param (seam: shared package build; catches type breakage for server/cli consumers).

## Unchanged invariants

- The eight tool modules' exports and JSON Schema definitions; the entity-decode helpers and their suite; the archived-task `isError` propagation behavior; server and cli API-client call sites.

## Skills to use

- `verification-before-completion` (required)
- `systematic-debugging` if the build or tests surface unexpected failures

## Non-goals / Later

- No rewrite of tool modules to `McpServer`/`registerTool`; no `ServerOptions.cacheHints` tuning; no compose, auth, or deploy work; nothing in the requirements Non-goals.

## Deferred questions

- Codemod manifest target inside this pnpm workspace. Working assumption: `--dry-run` shows `mcp/package.json`. CHANGE IF: dry-run shows the root manifest, in which case skip the codemod and migrate manually.
- tsconfig requirements for TS 6 with v2. Working assumption: `"types": ["node"]` suffices. CHANGE IF: `tsc --noEmit` surfaces further v2-specific requirements; fix minimally and note them.
- Per-request envelope enforcement on stdio connections. Working assumption: the `serveStdio` entry manages era and envelope per connection. CHANGE IF: Task 003's probes show different stdio behavior; then 003 characterizes and pins the observed behavior.

## Acceptance criteria

- `pnpm --filter @veritas-kanban/mcp build` green; `pnpm --filter @veritas-kanban/mcp exec vitest run` green; `pnpm --filter @veritas-kanban/shared build` green.
- `grep -rn "@mcp-codemod-error" mcp/src` empty; `grep -rn "hono" mcp/src mcp/package.json` empty; no `-32002` emission anywhere in `mcp/src`.
- The report names the applied posture verdict and its Task 001 source.
