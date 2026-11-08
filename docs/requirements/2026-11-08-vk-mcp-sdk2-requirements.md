# vk-mcp SDK v2 migration requirements

## Problem statement

The deployed `vk-mcp` endpoint negotiates MCP protocol `2025-11-25` because it is built on `@modelcontextprotocol/sdk` 1.29. opencode's connection pool (`pool: true`, already configured on every MCP server in `~/.config/opencode/opencode.json`) shares one connection across directories only for servers that negotiate `2026-07-28`. Until the server speaks the modern revision, pooling stays dormant (one dedicated connection per opencode directory) and the ecosystem's modern capabilities are out of reach. The deployed Hermes-agent image already speaks `2026-07-28` (upstream v2026.8.16.2 and later, default `protocol: auto`), and opencode v2.2.6 ships a modern-capable client; both consumers are ready today. Only the provider half is missing.

## User-facing behavior

From the client's perspective after the migration and cutover:

- Modern clients (opencode, Hermes) negotiate `2026-07-28`. opencode's pool warning (`mcp pool ignored: server speaks an older protocol`) disappears after an `opencode.service` restart, and one connection is shared across directories.
- Hermes' default `auto` negotiation: its legacy `initialize` probe is rejected with `-32022`, it falls back to `server/discover`, and its schema cache picks up the new `ttlMs`/`cacheScope` hints. No Hermes config change.
- Unknown tool names now return a `-32602` protocol error instead of an `isError: true` text result. This matches the SDK's own convention and lets clients self-heal stale tool catalogs (Hermes re-probes its cache on catalog-invalidating errors).
- Resource reads of missing tasks/URIs return `-32602` (previously `-32002`/internal error). Tool-call failures that come from the VK API keep today's `isError` text-result shape.
- All ~39 tools, the `kanban://` resources, and the entity-decode behavior are unchanged in content.
- The endpoint URL, path token, Traefik route, port, health endpoint, and auth model are unchanged. The theBox deploy itself is a separate, later OpsPilot cutover; nothing in this plan deploys.

## Design decisions

1. **SDK v2 packages, low-level `Server` kept.** Swap `@modelcontextprotocol/sdk ^1.29.0` for `@modelcontextprotocol/server ^2.4.0` + `@modelcontextprotocol/core ^2.4.0` (core for the request schema constants). The low-level `Server` with `setRequestHandler('<method>', handler)` is the smallest diff from today's code; `McpServer`/`registerTool` would rewrite the tool-module pattern for no gain. Handlers keep returning `{content, isError}` results (still valid authoring shapes in v2).
2. **`serveStdio(factory, { legacy: 'reject' })` as the entry point.** Nothing in a hand-constructed v2 `Server` speaks 2026-07-28 on the wire; the `serveStdio` serving entry owns era negotiation, the per-request envelope, `resultType` injection, cache-hint emission, and `server/discover`. `legacy: 'reject'` is the approved modern-only posture (both consumers verified modern-capable; Marco confirmed no other clients).
   Decision rule: if the local gateway boot probe proves supergateway cannot drive a `legacy: 'reject'` child, fall back to the v2 default `legacy: 'serve'` (dual-era per connection, zero extra code, both consumers still served modern). Any further failure escalates to Marco before shipping. CHANGE IF: the gateway chain probe fails against `reject` and also fails against `serve`, in which case supergateway's stdio modern relay is insufficient and the plan returns to Marco with evidence.
3. **supergateway bumps 4.1.0 → 4.2.1** (Dockerfile `npm install -g supergateway@4.1.0`). The documented 2026-07-28 relay improvements are in the 4.2.x line; 4.2.1 is release-notes drop-in ("no breaking changes, no flag changes"). The 4.1.0 pin predates modern relay support and is the plan's top integration risk.
4. **Deployment shape frozen.** The process stays a stdio child under supergateway, Streamable HTTP out, port 8020, `--streamableHttpPath /<token>/mcp`, `/healthz` via `--healthEndpoint`. Traefik, path token, network isolation, and the no-client-key auth model carry over untouched. Native in-process HTTP serving (the hono adapter, option B) is deliberately parked as a later simplification plan.
5. **Tool modules keep their export shape.** `{xxxTools, handleXxxTool(name, args)}` with hand-written JSON Schema `inputSchema` objects and internal zod validation ports as-is; v2 accepts JSON Schema tool definitions and `{content, isError}` results. This keeps the 6 existing test files stable. The tool definitions' `inputSchema` are plain JSON Schema objects already.
6. **Unknown tool names become `-32602`.** Today the dispatcher returns an `isError` text result for unknown names. v2's own convention is a `-32602 InvalidParams` rejection, which doubles as a catalog-invalidation signal for clients with stale caches.
7. **VK API fetches gain a ~30s timeout.** `mcp/src/utils/api.ts` uses bare `fetch` with no timeout; pooling amplifies one hung call into every opencode directory's VK access at once. A bounded `AbortSignal` timeout turns a hang into a clean, fast `isError` result.
8. **Cache hints: SDK defaults only.** When serving modern, the v2 serving layer always emits `ttlMs`/`cacheScope` with the most conservative defaults (`0`/`private`): no immortal client caches, no stale-catalog window after deploys, no tuning in this plan. `ServerOptions.cacheHints` tuning is parked.
9. **Healthcheck stays gateway-level.** supergateway's `--healthCheck server` mode initializes and pings the child, which a modern-only child may answer into a permanent false-503. The current default gateway check (with its known limitation: green while the child is dead) carries over and gets documented.
10. **Version bump.** `mcp/package.json` 4.3.2 → 4.4.0: the wire protocol changes, the tool surface does not; the version is advertised in `serverInfo`.

## Constraints and dependencies

- Consumers: exactly opencode v2.2.6 (modern-capable, pooled) and Hermes-agent ≥ v2026.8.16.2 (modern-capable, `protocol: auto`). Marco confirmed on 2026-11-07 that no other client talks to vk-mcp.
- pnpm workspace: `mcp/` shares the root `pnpm-lock.yaml`; dependency swaps run through workspace-aware pnpm, and the upgrade codemod must be verified (dry-run) to target `mcp/package.json`, not the root manifest.
- Toolchain: zod ^4.4.3 (v2 requires zod ≥ 4.2: compatible), TypeScript ^6, Node 22 alpine (v2 requires Node 20+: compatible), ESM (`"type": "module"`).
- The VK server API (`http://veritas-kanban:3001`) is the data backend; `server/discover` and `tools/list` must stay independent of it (negotiation and liveness probes must not read as dead when VK is down).
- Deploy/cutover on theBox belongs to @opspilot with Marco's confirmation (per `vk-mcp-central/003` blast radius); this plan ships code and local verification only.
- Integration branch: `homelab` (the branch the deployed image builds from); plan worktree `feat/vk-mcp-sdk2` at `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2`.

## Must-handle behaviors (from the edge-case analysis)

- The gateway chain (supergateway 4.2.1 + modern-only stdio child) boots and serves a modern client end-to-end locally before cutover; this is the thin real-data slice every later task depends on.
- Legacy `initialize` offers are rejected with `-32022` (Hermes keys its fallback on this code); `server/discover` stays reachable and VK-API-independent.
- `tools/list`, `resources/list`, and `resources/read` responses carry `ttlMs`/`cacheScope` (SDK defaults); every handler return path (success, `isError`, error) stays result-compliant under the modern envelope.
- Missing task/URI reads surface `-32602` via the SDK's typed error mechanism (plain `Error` throws would become internal `-32603`).
- One hung VK API call cannot stall the endpoint unboundedly (fetch timeout).
- The existing behavioral suites keep passing: entity-decode (pure), archived-task error propagation (`isError` text), per-module tool tests.

## Explicit unknowns (working assumptions, pinned at implementation)

- Exact stdio wire frame for the `legacy: 'reject'` rejection (docs quote the HTTP 400 shape only). Assumption: `-32022` code visible to clients; pinned by the protocol test suite.
- supergateway 4.2.1 relaying a modern-only stdio child (undocumented combination). Assumption: works per its documented modern support; pinned by the thin-slice boot probe; fallback ladder in Design decision 2.
- tsconfig specifics for TS 6 with v2 (public docs silent). Assumption: `"types": ["node"]` plus current settings suffice; pinned by a real `tsc --noEmit`.
- Upgrade codemod manifest target inside this pnpm workspace. Assumption: `--dry-run` reveals the target before any write; manual fixes follow the guide's manual list.
- Discover advertisement configurability under `serveStdio` (docs document `legacy` and probe knobs only). Assumption: entry defaults suffice; pinned by inspecting the discover response in the protocol tests.

## Non-goals

- Native in-process HTTP serving (drop supergateway): parked follow-up plan, including any path-token/auth rework.
- Client API keys or any auth change at any layer.
- Cache-hint tuning beyond SDK defaults.
- subscriptions/listen, MRTR, tasks extension, or any other 2026-07-28 capability vk-mcp does not use.
- Changes to the VK server, Hermes config, opencode config, or Traefik.
- Legacy-client compatibility beyond the `legacy: 'serve'` fallback rule (no third client exists).
- The theBox deploy itself (OpsPilot cutover, separate handover after this plan closes).
