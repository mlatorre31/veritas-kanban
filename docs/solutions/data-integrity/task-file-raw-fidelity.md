---
title: 'Task .md rewrites must preserve raw frontmatter and body; stage with temp file and atomic rename'
category: data-integrity
date: '2026-10-24'
tags:
  - task-files
  - data-integrity
  - gray-matter
related_components:
  - server/src/services/task-service.ts
  - server/src/__tests__/task-service.test.ts
---

## Problem

Any rewrite of a task `.md` file through `taskToMarkdown` is silently lossy. The first
implementation of archive-time `archivedAt` stamping (2026-10-24, feature vk-archive-tools)
rebuilt the file from the parsed `Task` object and would have destroyed data on every
archive; the reviewers caught it before merge.

## Root cause

`parseTaskFile` constructs the `Task` from an explicit field whitelist: frontmatter keys it
does not know (`agents`, `costPrediction`, `actualCost`, `runMode`, `qaGate`, and any
hand-added key) are dropped, and the `## Review Comments` body section is stripped into
`reviewComments` (which `taskToMarkdown` re-renders in a lossy `- file:line - content`
form). `taskToMarkdown(roundTrippedTask)` therefore never reproduces the original file.
Historically this was invisible because archiving was a plain rename (byte-preserving) and
restores were the only rewrite path.

## Solution

Mutations that must preserve the file read the RAW file content, modify only the intended
frontmatter keys via gray-matter, and write atomically:

1. `matter(rawContent)`, spread `parsed.data`, set/remove only the target keys
   (archive adds `archivedAt`; restore sets `status: 'done'` + fresh `updated`, deletes `archivedAt`).
2. Re-emit with `matter.stringify(parsed.content, data)` so the body survives untouched.
3. Write to a temp file in the DESTINATION directory (keeps `rename` on one filesystem and,
   with a `.md.tmp` suffix, invisible to every directory scan, which filters on `.md`).
4. `fs.rename(tmp, dest)`, then `fs.unlink(source)`. Never truncate-rewrite a live file:
   an ENOSPC or crash mid-write would leave a partial file that `parseTaskFile` happily
   parses as a valid "Untitled" task (id falls back to the filename prefix).

The invariant is pinned by the fidelity tests in `server/src/__tests__/task-service.test.ts`
(archive fidelity, restore fidelity, legacy files without `archivedAt`) and
`server/src/__tests__/task-archive-restore-roundtrip.test.ts`.

## Key takeaway

`taskToMarkdown(parseTaskFile(x))` is not `x`: treat the whitelist as lossy and preserve raw
file content for any archive/restore/move-style mutation, staging through a same-directory
temp file with atomic rename.
