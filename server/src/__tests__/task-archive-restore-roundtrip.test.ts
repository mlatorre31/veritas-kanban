/**
 * Validation tests for the archive/restore lifecycle (vk-archive-tools).
 *
 * Complements task-service.test.ts with the round-trip behaviors that were
 * thinly covered: restore write-through to the active board, the
 * single-clock-read guarantee on `updated`, the null contract, double archive,
 * and restoring a legacy archived file without archivedAt.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { TaskService } from '../services/task-service.js';

describe('TaskService archive/restore round trip', () => {
  let service: TaskService;
  let testRoot: string;
  let tasksDir: string;
  let archiveDir: string;

  beforeEach(async () => {
    const uniqueSuffix = Math.random().toString(36).substring(7);
    testRoot = path.join(os.tmpdir(), `veritas-validation-archive-${uniqueSuffix}`);
    tasksDir = path.join(testRoot, 'active');
    archiveDir = path.join(testRoot, 'archive');

    await fs.mkdir(tasksDir, { recursive: true });
    await fs.mkdir(archiveDir, { recursive: true });

    service = new TaskService({ tasksDir, archiveDir });
  });

  afterEach(async () => {
    service.dispose();
    if (testRoot) {
      await fs.rm(testRoot, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('puts the restored task back on the active board with status done and no archivedAt', async () => {
    const task = await service.createTask({ title: 'roundtrip', project: 'demo' });
    expect(await service.archiveTask(task.id)).toBe(true);
    expect(await service.getTask(task.id)).toBeNull();

    const restored = await service.restoreTask(task.id);
    expect(restored).not.toBeNull();

    // Cache write-through: active listing sees the task again
    const active = await service.listTasks();
    expect(active.map((t) => t.id)).toContain(task.id);
    const listed = active.find((t) => t.id === task.id)!;
    expect(listed.status).toBe('done');
    expect(listed.archivedAt).toBeUndefined();
    expect(listed.project).toBe('demo');

    // Disk agrees with the cache
    const files = await fs.readdir(tasksDir);
    const match = files.find((f) => f.startsWith(`${task.id}-`));
    expect(match).toBeDefined();
    const raw = await fs.readFile(path.join(tasksDir, match!), 'utf-8');
    expect(raw).toMatch(/^status: done$/m);
    expect(raw).not.toMatch(/^archivedAt:/m);
  });

  it('returns an updated timestamp identical to the one written to disk', async () => {
    const task = await service.createTask({ title: 'roundtrip' });
    await service.archiveTask(task.id);

    const restored = await service.restoreTask(task.id);
    expect(restored).not.toBeNull();

    const raw = await fs.readFile(path.join(tasksDir, `${task.id}-roundtrip.md`), 'utf-8');
    const updatedMatch = raw.match(/^updated: '?([^'\n]+)'?$/m);
    expect(updatedMatch).not.toBeNull();
    expect(new Date(updatedMatch![1]).getTime()).toBe(new Date(restored!.updated).getTime());
  });

  it('returns null when the id is unknown or still active, leaving files untouched', async () => {
    await service.createTask({ title: 'roundtrip' });

    expect(await service.restoreTask('task_20990101_missing')).toBeNull();

    // The active task is not restorable and was not disturbed
    const active = await service.listTasks();
    expect(active).toHaveLength(1);
    expect(await service.restoreTask(active[0].id)).toBeNull();
    expect((await fs.readdir(tasksDir)).filter((f) => f.endsWith('.md'))).toHaveLength(1);
    expect((await fs.readdir(archiveDir)).filter((f) => f.endsWith('.md'))).toHaveLength(0);
  });

  it('refuses to archive an already-archived task and leaves the archive file untouched', async () => {
    const task = await service.createTask({ title: 'roundtrip' });
    expect(await service.archiveTask(task.id)).toBe(true);

    const archivedFile = path.join(archiveDir, `${task.id}-roundtrip.md`);
    const before = await fs.readFile(archivedFile, 'utf-8');
    expect(await service.archiveTask(task.id)).toBe(false);
    expect(await fs.readFile(archivedFile, 'utf-8')).toBe(before);

    // Still exactly one archived file, no .tmp leftovers
    const archiveFiles = await fs.readdir(archiveDir);
    expect(archiveFiles.filter((f) => f.startsWith(`${task.id}-`))).toHaveLength(1);
    expect(archiveFiles.filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
  });

  it('restores a legacy archived file that never had archivedAt', async () => {
    const id = 'task_20260101_legacy';
    await fs.writeFile(
      path.join(archiveDir, `${id}-legacy.md`),
      `---
id: ${id}
title: Legacy Roundtrip
type: code
status: done
priority: medium
created: '2026-01-01T00:00:00.000Z'
updated: '2026-01-02T00:00:00.000Z'
---
Legacy body.
`,
      'utf-8'
    );

    const restored = await service.restoreTask(id);
    expect(restored).not.toBeNull();
    expect(restored?.status).toBe('done');
    expect(restored?.archivedAt).toBeUndefined();

    // File moved back out of the archive
    expect((await fs.readdir(archiveDir)).filter((f) => f.endsWith('.md'))).toHaveLength(0);
    expect((await fs.readdir(tasksDir)).some((f) => f.startsWith(`${id}-`))).toBe(true);
  });
});
