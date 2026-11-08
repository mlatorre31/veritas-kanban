# 006: docs/mcp README modern-only correction

## Context

Whole-plan integration review FIX-DEBT finding, missed in brief 005: `docs/mcp/README.md` still documents the pre-migration stack and now contradicts the shipped server. Cited anchors: line 89 (`- **@modelcontextprotocol/sdk v1.27** - uses the official TypeScript SDK.`), line 786 (`| MCP SDK | 1.27.1 | @modelcontextprotocol/sdk |`), line 787 (protocol `2024-11-05`), line 829 (`_Last updated: 2026-05-16 · VK v4.3.2 · 36 tools / 8 categories_`), line 5 (advertises "any MCP client"). The shipped reality: `@modelcontextprotocol/server` + `core` 2.4.0, protocol 2026-07-28 modern-only (legacy `initialize` rejected with `-32022`), version 4.4.0, 39 tools.

## Global constraints

- Worktree `~/dev/worktrees/veritas-kanban/vk-mcp-sdk2` on `feat/vk-mcp-sdk2`; integration branch `homelab`.
- No em dash character in any written text, including code comments and commit messages.

Routing category: ROUTINE

## Objective

Make `docs/mcp/README.md` describe the server that actually shipped, including its modern-only contract.

## Scope

- R1. Correct the SDK and protocol references: the v1.27 bullet (line 89 area), the SDK row (line 786 area: `@modelcontextprotocol/server` + `core` 2.4.0), the protocol row (line 787 area: `2026-07-28`), and any other line in the file asserting SDK 1.x or a pre-2026 protocol.
- R2. Add a short modern-only note near the client list: the server speaks MCP 2026-07-28; clients that open with a legacy `initialize` handshake are rejected with `-32022`; clients with automatic negotiation (opencode, Hermes) connect without configuration. Amend the "any MCP client" claim on line 5 so it is true (legacy-handshake-only clients are not).
- R3. Update the footer line: current date, VK v4.4.0, 39 tools / 8 categories (verify the tool count and category count against `mcp/src` before writing: `list_tasks` through `reorder_projects` per the Task 003 probe).
- R4. Sweep: `grep -n "1\.27\|2024-11-05\|4\.3\.2" docs/mcp/README.md` must return no stale hits; do not touch any other docs file.

## Files

- Modify: `docs/mcp/README.md`

## Test scenarios

- Content fidelity: every changed claim traces to shipped reality (versions from `mcp/package.json`, tool count from the Task 003 chain probe output, protocol and rejection code from the pinned protocol suite).
- Sweep: the R4 grep is clean.

## Skills to use

- `verification-before-completion` (required)

## Non-goals / Later

- No code changes, no other docs files.

## Acceptance criteria

- The R4 grep is clean; the SDK, protocol, version, tool-count, and modern-only claims in the file match the shipped state.
