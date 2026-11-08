# 004: Deploy artifacts and cutover notes

## Context

Requirements: `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md` (Design decisions 3 and 9). Tasks 002 and 003 produced the migrated, protocol-verified server. The image installs supergateway via `Dockerfile:82` (`RUN npm install -g supergateway@4.1.0`, comment lines 80-81 describe the stdio bridge). The deployed compose template lives in the agents-dev repo at `/home/server/dev/projects/agents-dev/deploy/veritas-kanban/docker-compose.yml` (read-only for this task; agents-dev owns any change to it).

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- Requirements at `docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.
- Modern-only posture per Task 001/002 verdict.
- supergateway 4.2.1; no compose, Traefik, or auth changes; theBox deploy out of scope.
- No em dash character in any written text, including code comments, commit messages, and the cutover notes.

Routing category: ROUTINE

## Objective

Point the production image at supergateway 4.2.1 and write the OpsPilot cutover notes that turn Task 003's local evidence into a deploy-day checklist.

## Scope

- R1. `Dockerfile:82`: `supergateway@4.1.0` to `supergateway@4.2.1`; keep the descriptive comment above it accurate.
- R2. Compose compatibility evidence: read the agents-dev compose template (cross-project read only, no edit) and confirm every flag it passes to supergateway (`--stdio`, `--outputTransport streamableHttp`, `--port 8020`, `--streamableHttpPath`, `--healthEndpoint`) remains valid on 4.2.1 per its release notes ("no breaking changes: everything new is behind a new flag or a config file, and a 4.1.0 command line runs as it did", supergateway 4.2.0 release). Record the check in the report; the compose file is not edited.
- R3. Create `docs/plans/vk-mcp-sdk2/cutover-notes.md` for the OpsPilot handover:
  - Post-cutover verifications: legacy `initialize` probe answered with the modern-only rejection; `server/discover` probe answers with `2026-07-28` in supported versions; `tools/call` round trip returns real data with `resultType: "complete"`; Traefik header spot-check that `Mcp-Method`, `Mcp-Name`, and `MCP-Protocol-Version` headers pass through (these are required on every 2026-07-28 POST: supergateway rejects missing headers with `400 -32020` before reaching the child, per the Task 001 probe, and JSON-RPC errors may arrive as SSE `data:` frames with HTTP 200).
  - opencode: restart `opencode.service` after the cutover to activate pooling; the `mcp pool ignored: server speaks an older protocol` warning disappears.
  - Hermes: restart the gateway; it reconnects via its default `auto` negotiation (handshake rejected as modern-only, then discover). A transient tool-call error window during the container recreate is normal.
  - Healthcheck: the gateway-level `/healthz` check carries over; its known limitation (green while the child process is dead) is documented as pre-existing, not a regression.
  - Rollback: redeploy the previous image SHA.
  - Local pre-cutover re-verification: `node mcp/scripts/verify-chain.mjs` against a running local VK server (env: `VK_API_URL`, ambient `VK_API_KEY`; `CHAIN_PORT` overrides the gateway port, default 8112); every probe must pass. Also name `mcp/src/__tests__/protocol-negotiation.test.ts` as the first place to re-check after any SDK version bump: its claim-less-envelope characterization pins SDK-internal connection-phase behavior that a minor bump can change.
- R4. Final verification: `pnpm --filter @veritas-kanban/mcp build` and `pnpm --filter @veritas-kanban/mcp exec vitest run` green on the final tree.

## Files

- Modify: `Dockerfile`
- Create: `docs/plans/vk-mcp-sdk2/cutover-notes.md`

## Interfaces

- Consumes: Task 003's green suite and chain evidence (the notes reference verified behaviors, not assumptions).
- Produces: `docs/plans/vk-mcp-sdk2/cutover-notes.md`, consumed by the Phase F OpsPilot handover.

## Skills to use

- `verification-before-completion` (required)

## Non-goals / Later

- No compose edits (agents-dev owns that file), no deploy execution, no version bumps (Task 002 set 4.4.0), no auth changes.

## Acceptance criteria

- `Dockerfile` pins 4.2.1; the flag-compatibility check is recorded with its source; `cutover-notes.md` covers verifications, opencode restart, Hermes expectations, healthcheck limitation, and rollback; full suite green.
