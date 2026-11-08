---
title: "MCP TypeScript SDK v2 speaks 2026-07-28 only through serving entries; supergateway relays it statelessly"
category: integrations
scope: reusable
applies_when: building or upgrading a TypeScript MCP server, or debugging its protocol negotiation with SDK v2 packages or supergateway
retire_when: a future @modelcontextprotocol/server minor makes hand-constructed servers speak 2026-07-28 by default or changes serveStdio-era semantics (check the SDK's support-2026-07-28 migration doc for the current default)
date: "2026-11-08"
tags:
  - mcp
  - sdk-v2
  - protocol-2026-07-28
  - supergateway
related_components:
  - mcp/src/index.ts
  - mcp/scripts/verify-chain.mjs
  - mcp/src/__tests__/protocol-negotiation.test.ts
---

## Problem

After migrating to `@modelcontextprotocol/server` 2.4.0, a hand-constructed `new Server(...)` kept speaking the 2025-era protocol, and the wire behavior of the modern revision (negotiation, rejection codes, envelope enforcement, gateway interplay) was undocumented in one place.

## Root cause

In SDK v2 nothing puts a `2026-07-28` byte on the wire by default: era negotiation, the per-request `_meta` envelope, `resultType` injection, `ttlMs`/`cacheScope` hints, and `server/discover` all belong to the serving entries (`serveStdio`, `createMcpHandler`, the framework adapters). Separately, supergateway 4.2.x runs modern children statelessly (a fresh child per request) and enforces the `mcp-protocol-version` / `mcp-method` / `mcp-name` headers itself.

## Solution

Serve via `serveStdio(() => buildServer(), { legacy: 'reject' })`; handlers register by method string and keep returning `{ content, isError }`. Observed wire facts to pin in tests: legacy `initialize` is rejected with `-32022` plus `data.supported` (as an SSE frame with HTTP 200 through supergateway, kept-open on direct stdio); claim-less requests are `-32022` during the connection's opening phase and `-32602` once a modern request pins it; supergateway spawns and SIGTERMs a child per request, so nothing may rely on connection pinning.

## Key takeaway

Treat the v2 serving entry as the protocol switch: choose the era and legacy posture there, and verify negotiation at the wire (spawned child plus gateway probes), never through in-process handler tests alone.
