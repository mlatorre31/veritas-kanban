# 001: Gateway-chain feasibility spike

## Context

Requirements: `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md` (Design decisions 2 and 3). This spike decides the plan's riskiest unknown before any committed code: whether supergateway 4.2.1 can boot and relay a modern-only v2 stdio child. Facts already pinned: a hand-constructed v2 `Server` speaks the 2025-era protocol by default; `serveStdio` from `@modelcontextprotocol/server/stdio` is the serving entry that owns era negotiation, `server/discover`, envelope, and result handling; `legacy: 'reject'` is documented for the rejection shape on HTTP (400 + code `-32022` + `data.supported`) and claimed to keep the stdio connection open for a modern opening; supergateway 4.2.x documents 2026-07-28 relay for remote and combined servers, but the stdio-child relay is undocumented.

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- Requirements at `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.
- supergateway 4.2.1; no compose, Traefik, or auth changes; theBox deploy out of scope.
- Upgrade codemod, when used in later tasks, runs `--dry-run` first.
- No em dash character in any written text, including code comments and commit messages.
- Plan dir `docs/plans/vk-mcp-sdk2/`; VK project `veritas-kanban-a0z0QD`, sprint `vk-mcp-sdk2-hW3YMt`.

Routing category: STANDARD

## Objective

Produce the recorded posture verdict for the migration: `reject` if supergateway 4.2.1 fully relays a `legacy: 'reject'` v2 stdio child, `serve` if only the `legacy: 'serve'` default yields a working chain, or BLOCKED evidence if neither does.

## Scope

Everything under `/tmp/opencode/vk-mcp-spike/`. Zero changes to the repo.

- U1. Scratch package: `package.json` (`"type": "module"`), deps `@modelcontextprotocol/server` and `@modelcontextprotocol/core` at the latest published 2.x, installed with npm or pnpm in the scratch dir. Plain ESM JS, no TypeScript build.
- U2. Child server `index.js`: `new Server({ name: 'spike', version: '0.0.0' }, { capabilities: { tools: {} } })`; one tool `echo` (JSON Schema `inputSchema` `{ message: string }`, handler returns `{ content: [{ type: 'text', text: <message> }] }`); served via `serveStdio(() => server, { legacy: 'reject' })` imported from `@modelcontextprotocol/server/stdio`.
- U3. Boot: `npx -y supergateway@4.2.1 --stdio "node index.js" --outputTransport streamableHttp --port 8111 --streamableHttpPath /spike/mcp --healthEndpoint /healthz`.
- U4. Probe matrix, each a curl POST to `http://127.0.0.1:8111/spike/mcp` with JSON-RPC bodies, recording command and full response:
  - Modern opening: `server/discover` with `params._meta` carrying `io.modelcontextprotocol/protocolVersion: "2026-07-28"` and `io.modelcontextprotocol/clientCapabilities: {}`. Expect a DiscoverResult whose supported versions include `2026-07-28`.
  - `tools/list` with the same envelope: expect the `echo` tool plus `ttlMs` and `cacheScope` on the result.
  - `tools/call` of `echo` with the envelope: expect the text content and `resultType: "complete"` in the raw body.
  - Legacy opening: `initialize` with `protocolVersion: "2025-11-25"`: expect rejection; record the exact code and shape seen through the gateway.
  - No envelope: `tools/list` without `_meta`: record what comes back.
  - `GET /healthz`: expect `ok`.
- U5. If any U4 probe fails or the gateway cannot boot the child under `reject`: rebuild the child with `legacy: 'serve'` (the documented default) and repeat U4. Apply the decision rule in Objective. If neither posture yields a green chain, stop and report BLOCKED with the full probe log; do not try supergateway 4.1.0 or other versions.

## Test scenarios

- Happy path: U4 modern opening, tools/list, tools/call through the gateway (seam: raw JSON-RPC over the gateway's streamableHttp endpoint; this is the only seam that proves the relay, an in-process test would miss it).
- Edge cases: no-envelope request (seam: same endpoint; characterizes whether the gateway or child enforces the envelope).
- Error paths: legacy initialize rejection (seam: same endpoint; its code is what Hermes' `auto` negotiation keys on).

## Interfaces

- Produces: `posture verdict`, one of `'reject' | 'serve'`, plus the working boot command and probe log. Consumed by Task 002 (`index.ts` legacy option) and Task 003 (which initialize assertion applies).

## Skills to use

- `verification-before-completion` (report claims must match probe output verbatim).

## Non-goals / Later

- No repo changes, no VK data, no auth, no other supergateway versions, no Task 002 work.

## Deferred questions

- Exact stdio rejection frame for `legacy: 'reject'` (docs quote only the HTTP 400 shape). Working assumption: the code observed through the gateway is `-32022` or `-32601`, regardless of framing. CHANGE IF: the chain rejects modern openings under both postures, which is the BLOCKED branch.

## Acceptance criteria

- Report states the verdict, the exact working `npx supergateway` command, and the per-probe log; every claim traces to recorded output.
