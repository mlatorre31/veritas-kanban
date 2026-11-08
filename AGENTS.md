# AGENTS.md — veritas-kanban (homelab fork)

Fork of BradGroux/veritas-kanban (local-first task management and AI agent
orchestration). This fork carries the homelab deployment line: the `homelab`
branch builds the Docker image that runs the board and the vk-mcp MCP server
for homelab agents.

## Read first

- `CLAUDE.md` — upstream project conventions (architecture rules per package,
  quality gates, common mistakes). Still applies; do not duplicate it here.
- `docs/solutions/` — institutional knowledge (learnings by category). Check
  before planning; write there after significant work.

## Fork workflow

- Integration branch for local work is `homelab` (the deployed image builds
  from it; the theBox compose pins a fork SHA). `main` tracks upstream.
- Feature work: `feat/<slug>` worktree branches from `homelab`; reviewed
  `--no-ff` merges land on `homelab`; one commit per task.
- Deploys are not push-to-deploy: production runs a compose build pinned to a
  fork SHA, and cutover is a confirmation-gated OpsPilot procedure (see
  `docs/plans/*/cutover-notes.md`).

## Version and release rules

- `scripts/validate-release.mjs` (`pnpm validate:release`) requires all six
  `package.json` versions to equal the root version, plus matching README
  badge and CHANGELOG heading. Bump all packages together, never one.
- `pnpm-lock.yaml` is in `.prettierignore`: never let a formatter rewrite it;
  regenerate with `pnpm install --lockfile-only`
  (see docs/solutions/infrastructure/pnpm-lock-prettier-churn.md).
- CHANGELOG is Keep a Changelog style; the release heading must be
  `## [X.Y.Z] - YYYY-MM-DD`.

## Commands

```bash
pnpm build             # shared -> server -> web -> cli -> mcp
pnpm test              # vitest run (projects: server, web, mcp)
pnpm lint              # eslint; lint:budget caps warnings at 714
pnpm typecheck         # shared build + per-package tsc --noEmit
pnpm validate:release  # release gate
```

## Testing notes

- Tests are co-located in `<pkg>/src/__tests__/*.test.ts` (vitest).
- Live integration suites need a local VK server on `localhost:3001`; the
  established pattern is a throwaway instance (temp `VERITAS_DATA_DIR`, auth
  disabled, stopped afterwards).
- `node mcp/scripts/verify-chain.mjs` verifies the full MCP gateway chain
  (`CHAIN_PORT` overrides the port; 8112 is taken on the dev host).

## Conventions

- Conventional commits (`feat(mcp):`, `fix(server):`, `docs:`...); merges as
  `merge: <description> (<branch>)`.
- Prettier: 2-space, single quotes, printWidth 100. Zod v4 for validation.
- MCP tool errors: `isError` text results for tool-execution failures;
  protocol errors (`-32602`/`-32603`) for unknown tools, missing resources,
  and infrastructure failures.
- Planning artifacts live under `docs/` (`plans/`, `requirements/`,
  `handovers/`, `solutions/`).
