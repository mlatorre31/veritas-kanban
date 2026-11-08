---
title: "lint-staged prettier reformats pnpm-lock.yaml; ignore it and regenerate with --lockfile-only"
category: infrastructure
scope: reusable
applies_when: a pnpm workspace repo also runs lint-staged with a prettier glob covering *.yml
retire_when: lint-staged no longer runs prettier on yaml, or a pnpm release makes prettier-formatted lockfiles identical to native output (check by committing a dependency change and reading the lockfile diff)
date: "2026-11-08"
tags:
  - pnpm
  - lint-staged
  - prettier
  - lockfile
related_components:
  - .prettierignore
  - package.json
---

## Problem

Committing a dependency change reformatted `pnpm-lock.yaml` from pnpm's native single-line `resolution: { integrity }` style into multi-line Prettier style: ~7.4k noise lines in the commit, and pnpm's next write flips ~9.9k lines back, so every later dependency change carries whole-file churn and conflict-prone merges.

## Root cause

lint-staged's `"*.{json,md,yml,yaml}": ["prettier --write"]` glob matches `pnpm-lock.yaml`, and Prettier has no built-in ignore for it. The hook runs on every commit that stages the lockfile.

## Solution

Add `pnpm-lock.yaml` to a root `.prettierignore` (Prettier 3.8.3 honors the ignore for the exact paths lint-staged passes, so the hook becomes a no-op for the lockfile), then regenerate the file in pnpm's own format with `pnpm install --lockfile-only` and commit normally.

## Key takeaway

When a pnpm workspace commit shows more lockfile churn than the dependency change itself, a formatter hook is rewriting the lockfile; ignore the file for that formatter and regenerate with `--lockfile-only`.
