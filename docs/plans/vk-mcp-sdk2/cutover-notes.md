# vk-mcp cutover notes: SDK v2, modern-only (2026-07-28)

OpsPilot handover for the deploy of the migrated `vk-mcp` image. Plan and evidence:
`docs/plans/vk-mcp-sdk2/` (tasks 001 to 004). Requirements:
`docs/requirements/2026-11-08-vk-mcp-sdk2-requirements.md`.

What ships:

- `@modelcontextprotocol/server` 2.4.0 and `@modelcontextprotocol/core` 2.4.0 replace
  `@modelcontextprotocol/sdk` 1.29; the server is served through `serveStdio` with
  `legacy: 'reject'` (modern-only).
- `mcp/package.json` 4.4.0 (advertised as
  `_meta["io.modelcontextprotocol/serverInfo"].version`).
- supergateway 4.2.1 in the image, replacing 4.1.0 (`Dockerfile`).
- Everything else is unchanged: endpoint URL, path token, Traefik router and middleware,
  port 8020, `--streamableHttpPath /<token>/mcp`, `--healthEndpoint /healthz`, the
  no-client-key auth model, the theBox compose shape, the tool surface (39 tools) and
  the `kanban://` resources.

Compose compatibility: the agents-dev template's gateway command line
(`--stdio`, `--outputTransport streamableHttp`, `--port`, `--streamableHttpPath`,
`--healthEndpoint`) is valid on 4.2.1 unchanged. Source: the supergateway v4.2.0 release
notes ("No breaking changes: everything new is behind a new flag or a config file, and a
4.1.0 command line runs as it did"), the v4.2.1 notes ("No new options"), and 4.2.1's own
`--help` output, which lists all five flags with their 4.1.0 semantics. The compose file
is owned by agents-dev and is not edited by this plan.

## What changes on the wire

These are the client-visible differences to expect on deploy day, all verified locally in
Tasks 003 and 004:

- Only protocol revision `2026-07-28` is served. A legacy `initialize`
  (`protocolVersion: "2025-11-25"`) is rejected with code `-32022` and
  `data: { supported: ["2026-07-28"], requested: "2025-11-25" }`.
- `server/discover` returns the modern `DiscoverResult`, advertising `2026-07-28` in
  `supportedVersions` and reporting the server version `4.4.0` in
  `_meta["io.modelcontextprotocol/serverInfo"].version`.
- `tools/list` carries the SDK's conservative cache hints: `ttlMs: 0`,
  `cacheScope: "private"`.
- Results carry `resultType: "complete"`.
- Unknown tool names and reads of missing task URIs now answer `-32602` (Invalid Params)
  instead of an `isError` text result or `-32002`. Tool-call failures that come from the
  VK API keep the `isError` text-result shape.
- Every VK API request has a 30s upper bound, so a hung VK call fails fast as an
  `isError` result instead of stalling the endpoint.

## Before cutover

1. Confirm the image builds the 4.2.1 pin: `Dockerfile` carries
   `RUN npm install -g supergateway@4.2.1`.
2. Record the currently deployed image SHA (the `homelab` commit in the compose build
   context) for the rollback step.
3. Tag the running image as the pre-cutover safeguard, while it is still what
   `veritas-kanban:homelab` points at:

   ```bash
   docker tag veritas-kanban:homelab veritas-kanban:pre-sdk2
   ```

4. Re-run the local chain verification on the final tree, against a running VK server:

   ```bash
   pnpm --filter @veritas-kanban/mcp build
   ```

   ```bash
   VK_API_URL=http://localhost:3001 node mcp/scripts/verify-chain.mjs
   ```

   `VK_API_URL` defaults to `http://localhost:3001`; when VK auth is enabled, export the
   ambient `VK_API_KEY` first. `CHAIN_PORT` overrides the gateway port (default 8112).
   The script needs at least one task in VK because one probe calls `list_tasks`. It
   refuses an occupied port, stops the gateway it spawned, and exits non-zero on any
   failure. Every probe must pass and the last line must read `CHAIN OK: every probe
passed.` Paste that output into the cutover record.

## Cutover

Re-pin the compose build context to the migrated `homelab` commit and deploy only the two
services, as the template's own usage block states:

```bash
docker compose up -d --build veritas-kanban vk-mcp
```

No environment, volume, label, route, or Traefik change is required.

## Post-cutover verifications

Replace `<path-token>` with the deployed `streamableHttpPath` token. Two framing facts
matter: a JSON-RPC reply may arrive as a plain JSON body or as an SSE `data:` frame, both
with HTTP 200, and a JSON-RPC error also arrives with HTTP 200. Check the body, not the
status code.

1. Modern discovery. Expect HTTP 200, `supportedVersions` exactly `["2026-07-28"]`, and
   `_meta["io.modelcontextprotocol/serverInfo"].version` `4.4.0`.

   ```bash
   curl -sS -X POST 'https://vk-mcp.latorre.pw/<path-token>/mcp' -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2026-07-28' -H 'mcp-method: server/discover' --data '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
   ```

2. Real tool call. Expect the live task list inside `content[0].text`, `isError` absent or
   `false`, and `"resultType":"complete"` in the raw body. This is the end-to-end proof
   that gateway, child, and VK API all work.

   ```bash
   curl -sS -X POST 'https://vk-mcp.latorre.pw/<path-token>/mcp' -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2026-07-28' -H 'mcp-method: tools/call' -H 'mcp-name: list_tasks' --data '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_tasks","arguments":{},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
   ```

3. Modern-only posture. Expect HTTP 200 with an `error` object carrying `code: -32022`
   and `data.supported` containing `2026-07-28`, typically as an SSE `data:` frame.

   ```bash
   curl -sS -X POST 'https://vk-mcp.latorre.pw/<path-token>/mcp' -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2025-11-25' -H 'mcp-method: initialize' --data '{"jsonrpc":"2.0","id":3,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"legacy-probe","version":"0.0.0"}}}'
   ```

4. Binding-header pass-through through Traefik. Every `2026-07-28` POST must carry
   `mcp-protocol-version` and `mcp-method`, plus `mcp-name` on the methods whose request
   selects a named target: for `tools/call` it is the tool name and for `resources/read`
   it is the URI (supergateway 4.2.1's `NAME_FIELDS` mapping). Methods without a named
   target carry only the first two. Supergateway enforces the headers itself and rejects a
   missing or mismatched one with `400 -32020` before the child is reached. HTTP header
   names are case-insensitive, so these are the same headers a client or the Traefik
   access log shows as `Mcp-Method`, `Mcp-Name`, `MCP-Protocol-Version`. Two checks:
   - Step 2 succeeding already proves all three headers arrived, since the gateway would
     otherwise have answered `400 -32020` and no task data would be returned.
   - Repeat step 2 with the `-H 'mcp-name: list_tasks'` header removed. Expect `400` with
     `{"jsonrpc":"2.0","id":2,"error":{"code":-32020,"message":"Request header mcp-name
does not match the request body"}}` and no task data. That confirms the gateway sees
     the header set as sent (nothing upstream strips it) and that the rejection path is
     the gateway's, not the child's. The same shape comes back when
     `mcp-protocol-version` is removed.

5. Hermes reconnection. After restarting the Hermes gateway (see Client activation), confirm
   it reconnected to the migrated server: the gateway log (`journalctl` for the gateway
   service, or the container log) shows its MCP connect line with the tool count (39
   tools), or one real tool call through Hermes, such as `list_tasks`, returns task data. A
   gateway that never logs the connect, or repeated tool-call failures against a healthy
   vk-mcp container, means it has not reconnected; that is a rollback trigger (see
   Rollback).

## Client activation

- opencode: restart the service so its MCP connections are re-negotiated with pooling:

  ```bash
  sudo -n systemctl restart opencode.service
  ```

  A restart kills every running opencode session; get Marco's confirmation first. After
  the restart the `mcp pool ignored: server speaks an older protocol` warning disappears
  and one connection is shared across directories. No opencode config change.

- Hermes: restart the Hermes gateway. It reconnects with its default `protocol: auto`
  negotiation: the legacy `initialize` handshake is rejected as modern-only (`-32022`),
  it falls back to `server/discover`, and it picks up the new cache hints. Its schema
  cache refreshes through the new `ttlMs: 0` / `cacheScope: "private"` values. A transient
  tool-call error window during the container recreate is normal; retries after the
  container is healthy should succeed. No Hermes config change. Confirm reconnection with
  post-cutover step 5.

## Healthcheck

The compose healthcheck stays as deployed: `wget --spider http://localhost:8020/healthz`,
served by `--healthEndpoint /healthz`. supergateway's default `--healthCheck gateway` is
in force, and it answers `ok` while the gateway process is up. Its known limitation, a
green `/healthz` while the MCP child process is dead, is pre-existing and not a
regression of this cutover. Do not switch to `--healthCheck server`: it initializes and
pings the child, which a modern-only child may answer in a way that produces a permanent
false 503 (requirements design decision 9). Treat a failing probe or a hanging request,
not `/healthz` alone, as the liveness signal for the child.

## Rollback

Restore the pre-cutover image:

1. Restore the previous `homelab` commit SHA in the compose build context (the value
   recorded before cutover).
2. Restore the pre-cutover image under the deployed tag, using the safeguard taken before
   cutover:

   ```bash
   docker tag veritas-kanban:pre-sdk2 veritas-kanban:homelab
   ```

3. Start the two services from that image, explicitly without `--build` so the restore is
   not replaced by a rebuild from source:

   ```bash
   docker compose up -d veritas-kanban vk-mcp
   ```

Rollback triggers: a failing post-cutover probe that a retry does not clear, a gateway
healthcheck failure with a dead child, or the Hermes gateway failing to reconnect (no MCP
connect line with the tool count, or repeated tool-call failures, against a healthy vk-mcp
container).

Rollback is client-safe with no config change: the previous image serves `2025-11-25`,
which is what both consumers run today. opencode returns to one connection per directory
and the `mcp pool ignored: server speaks an older protocol` warning returns; pooling is
simply dormant again. Hermes' `auto` negotiation falls back to the legacy handshake. After
a rollback, a legacy `initialize` succeeds instead of returning `-32022`, which is the
quickest confirmation that the old server is answering.

## After any SDK version bump

Re-check `mcp/src/__tests__/protocol-negotiation.test.ts` first. Its claim-less-envelope
characterization pins SDK-internal connection-phase behavior (which frame is classified
as a legacy opening, which is envelope Invalid Params), and a minor SDK bump can change
that without changing anything vk-mcp owns. Then re-run `vitest run` and
`node mcp/scripts/verify-chain.mjs`; every probe must pass again.

## Recorded pre-cutover evidence (Tasks 003 and 004)

Observed on the local chain, supergateway 4.2.1 in front of the built `mcp/dist/index.js`
(the Task 003 script run repeated on this tree):

- `server/discover`: HTTP 200, `supportedVersions: ["2026-07-28"]`,
  `_meta["io.modelcontextprotocol/serverInfo"].version` `4.4.0`,
  `resultType: "complete"`.
- `tools/list`: `ttlMs: 0`, `cacheScope: "private"`, 39 tools.
- `tools/call` of `list_tasks`: real tasks, `isError` false, `"resultType":"complete"` in
  the raw body.
- Legacy `initialize` (`2025-11-25`): HTTP 200, SSE `event: message` + `data:` frame,
  `error.code` `-32022`, `data: { supported: ["2026-07-28"], requested: "2025-11-25" }`.
- A modern POST without `mcp-name` (or without `mcp-protocol-version`): HTTP 400, `-32020`,
  message `Request header <name> does not match the request body`, child never reached.
- `GET /healthz`: HTTP 200, body `ok`.
