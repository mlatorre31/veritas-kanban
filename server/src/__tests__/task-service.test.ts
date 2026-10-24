import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { TaskService } from '../services/task-service.js';

describe('TaskService', () => {
  let service: TaskService;
  let testRoot: string;
  let tasksDir: string;
  let archiveDir: string;

  beforeEach(async () => {
    // Create fresh test directories with unique suffix
    const uniqueSuffix = Math.random().toString(36).substring(7);
    testRoot = path.join(os.tmpdir(), `veritas-test-tasks-${uniqueSuffix}`);
    tasksDir = path.join(testRoot, 'active');
    archiveDir = path.join(testRoot, 'archive');

    await fs.mkdir(tasksDir, { recursive: true });
    await fs.mkdir(archiveDir, { recursive: true });

    service = new TaskService({
      tasksDir,
      archiveDir,
    });
  });

  afterEach(async () => {
    // Dispose watchers before removing directories
    service.dispose();
    // Clean up test directories
    if (testRoot) {
      await fs.rm(testRoot, { recursive: true, force: true }).catch(() => {});
    }
  });

  async function readArchivedFile(taskId: string): Promise<string> {
    const files = await fs.readdir(archiveDir);
    const match = files.find((f) => f.startsWith(`${taskId}-`) && f.endsWith('.md'));
    if (!match) throw new Error(`No archived file for ${taskId}`);
    return fs.readFile(path.join(archiveDir, match), 'utf-8');
  }

  describe('Task file parsing', () => {
    it('should parse a valid task file', async () => {
      const taskContent = `---
id: task_20260126_abc123
title: Test Task
type: code
status: todo
priority: high
project: test-project
sprint: US-900
created: '2026-01-26T10:00:00.000Z'
updated: '2026-01-26T10:00:00.000Z'
---
This is the task description.

With multiple paragraphs.
`;
      await fs.writeFile(path.join(tasksDir, 'task_20260126_abc123-test-task.md'), taskContent);

      const tasks = await service.listTasks();
      expect(tasks).toHaveLength(1);

      const task = tasks[0];
      expect(task.id).toBe('task_20260126_abc123');
      expect(task.title).toBe('Test Task');
      expect(task.type).toBe('code');
      expect(task.status).toBe('todo');
      expect(task.priority).toBe('high');
      expect(task.project).toBe('test-project');
      expect(task.sprint).toBe('US-900');
      expect(task.description).toContain('This is the task description');
    });

    it('should parse a task with git metadata', async () => {
      const taskContent = `---
id: task_20260126_git123
title: Git Task
type: code
status: in-progress
priority: medium
created: '2026-01-26T10:00:00.000Z'
updated: '2026-01-26T10:00:00.000Z'
git:
  repo: my-repo
  branch: feature/test
  baseBranch: main
  worktreePath: /path/to/worktree
---
Code task with git info.
`;
      await fs.writeFile(path.join(tasksDir, 'task_20260126_git123-git-task.md'), taskContent);

      const tasks = await service.listTasks();
      const task = tasks[0];

      expect(task.git).toBeDefined();
      expect(task.git?.repo).toBe('my-repo');
      expect(task.git?.branch).toBe('feature/test');
      expect(task.git?.baseBranch).toBe('main');
      expect(task.git?.worktreePath).toBe('/path/to/worktree');
    });

    it('should parse a task with attempt history', async () => {
      const taskContent = `---
id: task_20260126_attempt123
title: Agent Task
type: code
status: blocked
priority: high
created: '2026-01-26T10:00:00.000Z'
updated: '2026-01-26T12:00:00.000Z'
attempt:
  id: attempt_001
  agent: claude-code
  status: complete
  started: '2026-01-26T11:00:00.000Z'
  ended: '2026-01-26T12:00:00.000Z'
attempts:
  - id: attempt_001
    agent: claude-code
    status: complete
    started: '2026-01-26T11:00:00.000Z'
    ended: '2026-01-26T12:00:00.000Z'
---
Task with agent attempt.
`;
      await fs.writeFile(
        path.join(tasksDir, 'task_20260126_attempt123-agent-task.md'),
        taskContent
      );

      const tasks = await service.listTasks();
      const task = tasks[0];

      expect(task.attempt).toBeDefined();
      expect(task.attempt?.agent).toBe('claude-code');
      expect(task.attempt?.status).toBe('complete');
      expect(task.attempts).toHaveLength(1);
    });

    it('should handle minimal task files', async () => {
      const taskContent = `---
id: task_minimal
title: Minimal Task
type: code
status: todo
priority: medium
created: '2026-01-26T10:00:00.000Z'
updated: '2026-01-26T10:00:00.000Z'
---
`;
      await fs.writeFile(path.join(tasksDir, 'task_minimal-minimal-task.md'), taskContent);

      const tasks = await service.listTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].description).toBe('');
    });

    it('should return empty array for empty directory', async () => {
      const tasks = await service.listTasks();
      expect(tasks).toEqual([]);
    });
  });

  describe('Task creation', () => {
    it('should create a task with all fields', async () => {
      const task = await service.createTask({
        title: 'New Task',
        description: 'Task description here',
        type: 'research',
        priority: 'high',
        project: 'my-project',
        sprint: 'US-900',
      });

      expect(task.id).toMatch(/^task_\d{8}_/);
      expect(task.title).toBe('New Task');
      expect(task.description).toBe('Task description here');
      expect(task.type).toBe('research');
      expect(task.status).toBe('todo');
      expect(task.priority).toBe('high');
      expect(task.project).toBe('my-project');
      expect(task.sprint).toBe('US-900');

      // Verify file was created
      const files = await fs.readdir(tasksDir);
      expect(files.some((f) => f.includes('new-task'))).toBe(true);
    });

    it('should create a task with minimal fields', async () => {
      const task = await service.createTask({
        title: 'Minimal',
      });

      expect(task.title).toBe('Minimal');
      expect(task.type).toBe('code'); // default
      expect(task.priority).toBe('medium'); // default
      expect(task.status).toBe('todo'); // default
    });

    it('should generate proper slugs for filenames', async () => {
      const task = await service.createTask({
        title: 'Test: Special Characters! & More?',
      });

      const files = await fs.readdir(tasksDir);
      const taskFile = files.find((f) => f.includes(task.id));
      expect(taskFile).toMatch(/test-special-characters-more/);
    });
  });

  describe('Task updates', () => {
    it('should update task fields', async () => {
      const task = await service.createTask({ title: 'Original' });

      // Small delay to ensure different timestamp
      await new Promise((r) => setTimeout(r, 10));

      const updated = await service.updateTask(task.id, {
        title: 'Updated Title',
        status: 'in-progress',
        priority: 'high',
      });

      expect(updated?.title).toBe('Updated Title');
      expect(updated?.status).toBe('in-progress');
      expect(updated?.priority).toBe('high');
      expect(new Date(updated!.updated).getTime()).toBeGreaterThanOrEqual(
        new Date(task.updated).getTime()
      );
    });

    it('should return null for non-existent task', async () => {
      const result = await service.updateTask('nonexistent', { title: 'Test' });
      expect(result).toBeNull();
    });

    it('should clear checkpoint when task is marked done', async () => {
      const task = await service.createTask({ title: 'Checkpointed Task' });
      await service.updateTask(task.id, {
        checkpoint: {
          step: 2,
          state: { step: 'mid-run' },
          timestamp: new Date().toISOString(),
        },
      });

      const completed = await service.updateTask(task.id, { status: 'done' });

      expect(completed?.checkpoint).toBeUndefined();
    });

    it('should rename file when title changes', async () => {
      const task = await service.createTask({ title: 'Original Name' });
      const originalFiles = await fs.readdir(tasksDir);

      await service.updateTask(task.id, { title: 'New Name' });
      const newFiles = await fs.readdir(tasksDir);

      expect(originalFiles.some((f) => f.includes('original-name'))).toBe(true);
      expect(newFiles.some((f) => f.includes('new-name'))).toBe(true);
      expect(newFiles.some((f) => f.includes('original-name'))).toBe(false);
    });
  });

  describe('Task deletion', () => {
    it('should delete a task', async () => {
      const task = await service.createTask({ title: 'To Delete' });

      const result = await service.deleteTask(task.id);
      expect(result).toBe(true);

      const tasks = await service.listTasks();
      expect(tasks).toHaveLength(0);
    });

    it('should return false for non-existent task', async () => {
      const result = await service.deleteTask('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('Task archival', () => {
    it('should move task to archive', async () => {
      const task = await service.createTask({ title: 'To Archive' });

      const result = await service.archiveTask(task.id);
      expect(result).toBe(true);

      // Task should be gone from active
      const activeTasks = await service.listTasks();
      expect(activeTasks).toHaveLength(0);

      // Task should be in archive
      const archiveFiles = await fs.readdir(archiveDir);
      expect(archiveFiles.some((f) => f.includes('to-archive'))).toBe(true);
    });

    it('should return false for non-existent task', async () => {
      const result = await service.archiveTask('nonexistent');
      expect(result).toBe(false);
    });

    it('should cleanup all orphaned files when archiving tasks with title changes', async () => {
      // Create a task
      const task = await service.createTask({ title: 'Original Title' });
      const originalFilename = `${task.id}-original-title.md`;

      // Verify initial file exists
      let activeFiles = await fs.readdir(tasksDir);
      expect(activeFiles).toContain(originalFilename);

      // Change title twice, creating orphaned files
      await service.updateTask(task.id, { title: 'Updated Title' });
      await service.updateTask(task.id, { title: 'Final Title' });

      // Manually create orphaned files to simulate stale slugs
      const orphanedFile1 = path.join(tasksDir, `${task.id}-updated-title.md`);
      await fs.copyFile(path.join(tasksDir, `${task.id}-final-title.md`), orphanedFile1);

      // Verify we have multiple files for the same task
      activeFiles = await fs.readdir(tasksDir);
      const taskFiles = activeFiles.filter((f) => f.startsWith(`${task.id}-`));
      expect(taskFiles.length).toBeGreaterThan(1);

      // Archive the task
      const result = await service.archiveTask(task.id);
      expect(result).toBe(true);

      // Verify ALL files for this task are removed from active
      activeFiles = await fs.readdir(tasksDir);
      const remainingTaskFiles = activeFiles.filter((f) => f.startsWith(`${task.id}-`));
      expect(remainingTaskFiles.length).toBe(0);

      // Verify ALL files were moved to archive
      const archiveFiles = await fs.readdir(archiveDir);
      const archivedTaskFiles = archiveFiles.filter((f) => f.startsWith(`${task.id}-`));
      expect(archivedTaskFiles.length).toBeGreaterThan(1);
    });
  });

  describe('Archived task timestamps', () => {
    it('stamps archivedAt on archive so getArchivedTask returns it', async () => {
      const before = Date.now();
      const task = await service.createTask({ title: 'Timestamped Archive' });

      const result = await service.archiveTask(task.id);
      expect(result).toBe(true);

      const raw = await readArchivedFile(task.id);
      expect(raw).toMatch(/^archivedAt: '?[0-9]{4}-[0-9]{2}-[0-9]{2}T/m);

      const archived = await service.getArchivedTask(task.id);
      expect(archived?.archivedAt).toBeDefined();
      const stamped = new Date(archived?.archivedAt as string).getTime();
      expect(Number.isNaN(stamped)).toBe(false);
      expect(stamped).toBeGreaterThanOrEqual(before - 1000);
      expect(stamped).toBeLessThanOrEqual(Date.now() + 1000);
    });

    it('restores with status done and no archivedAt in the restored frontmatter', async () => {
      const task = await service.createTask({ title: 'Restore Clears Stamp' });
      await service.archiveTask(task.id);
      expect((await service.getArchivedTask(task.id))?.archivedAt).toBeDefined();

      const restored = await service.restoreTask(task.id);
      expect(restored).not.toBeNull();
      expect(restored?.status).toBe('done');
      expect(restored?.archivedAt).toBeUndefined();

      const files = await fs.readdir(tasksDir);
      const match = files.find((f) => f.startsWith(`${task.id}-`));
      expect(match).toBeDefined();
      const raw = await fs.readFile(path.join(tasksDir, match!), 'utf-8');
      expect(raw).not.toMatch(/^archivedAt:/m);
      expect(raw).toMatch(/^status: done$/m);
    });

    it('parses and lists a legacy archived file without archivedAt', async () => {
      const legacy = `---
id: task_20260101_legacy
title: Legacy Archived
type: code
status: done
priority: medium
project: legacy-project
created: '2026-01-01T00:00:00.000Z'
updated: '2026-01-02T00:00:00.000Z'
---
Archived before archive time was recorded.
`;
      await fs.writeFile(path.join(archiveDir, 'task_20260101_legacy-legacy-archived.md'), legacy);

      const archivedTasks = await service.listArchivedTasks();
      const found = archivedTasks.find((t) => t.id === 'task_20260101_legacy');
      expect(found).toBeDefined();
      expect(found?.archivedAt).toBeUndefined();

      const byId = await service.getArchivedTask('task_20260101_legacy');
      expect(byId?.title).toBe('Legacy Archived');
      expect(byId?.archivedAt).toBeUndefined();
    });
  });

  describe('Archived file fidelity', () => {
    it('preserves non-whitelisted frontmatter keys and the Review Comments section', async () => {
      const id = 'task_20260301_preserve';
      const filename = `${id}-preserve-extras.md`;
      const original = `---
id: ${id}
title: Preserve Extras
type: code
status: in-progress
priority: high
project: demo
created: '2026-03-01T00:00:00.000Z'
updated: '2026-03-02T00:00:00.000Z'
agents:
  - agent-a
qaGate: true
costPrediction: 12.5
runMode: autonomous
actualCost: 3.25
---
Body survives archiving.

## Review Comments

- **src/a.ts:12** - Needs a guard clause.
`;
      await fs.writeFile(path.join(tasksDir, filename), original, 'utf-8');

      // Force the service to load the file into its cache before archiving
      const activeTasks = await service.listTasks();
      expect(activeTasks.some((t) => t.id === id)).toBe(true);

      const result = await service.archiveTask(id);
      expect(result).toBe(true);

      const archivedRaw = await readArchivedFile(id);
      expect(archivedRaw).toMatch(/^archivedAt: '?[0-9]{4}-[0-9]{2}-[0-9]{2}T/m);

      // Frontmatter keys outside parseTaskFile's whitelist survive untouched
      expect(archivedRaw).toMatch(/^agents:\n {2}- agent-a$/m);
      expect(archivedRaw).toMatch(/^qaGate: true$/m);
      expect(archivedRaw).toMatch(/^costPrediction: 12\.5$/m);
      expect(archivedRaw).toMatch(/^runMode: autonomous$/m);
      expect(archivedRaw).toMatch(/^actualCost: 3\.25$/m);

      // Body and review section survive verbatim
      expect(archivedRaw).toContain('Body survives archiving.');
      expect(archivedRaw).toContain('## Review Comments');
      expect(archivedRaw).toContain('- **src/a.ts:12** - Needs a guard clause.');

      // The live source file is moved, never rewritten in place
      await expect(fs.readFile(path.join(tasksDir, filename), 'utf-8')).rejects.toMatchObject({
        code: 'ENOENT',
      });

      // No leftover temp file in the archive directory
      const archiveFiles = await fs.readdir(archiveDir);
      expect(archiveFiles.filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
    });

    it('preserves non-whitelisted keys and the Review Comments section across restore', async () => {
      const id = 'task_20260301_restore';
      const filename = `${id}-restore-extras.md`;
      const original = `---
id: ${id}
title: Restore Extras
type: code
status: in-progress
priority: high
project: demo
created: '2026-03-01T00:00:00.000Z'
updated: '2026-03-02T00:00:00.000Z'
agents:
  - agent-a
qaGate: true
costPrediction: 12.5
runMode: autonomous
actualCost: 3.25
---
Body survives archiving and restoring.

## Review Comments

- **src/a.ts:12** - Needs a guard clause.
`;
      await fs.writeFile(path.join(tasksDir, filename), original, 'utf-8');
      await service.listTasks();
      expect(await service.archiveTask(id)).toBe(true);

      const restored = await service.restoreTask(id);
      expect(restored).not.toBeNull();
      expect(restored?.status).toBe('done');
      expect(restored?.archivedAt).toBeUndefined();

      const activeFiles = await fs.readdir(tasksDir);
      const match = activeFiles.find((f) => f.startsWith(`${id}-`) && f.endsWith('.md'));
      expect(match).toBeDefined();
      const raw = await fs.readFile(path.join(tasksDir, match!), 'utf-8');

      // Non-whitelisted frontmatter keys survive the restore
      expect(raw).toMatch(/^agents:\n {2}- agent-a$/m);
      expect(raw).toMatch(/^qaGate: true$/m);
      expect(raw).toMatch(/^costPrediction: 12\.5$/m);
      expect(raw).toMatch(/^runMode: autonomous$/m);
      expect(raw).toMatch(/^actualCost: 3\.25$/m);

      // Restore stamps status/updated and drops the archive stamp
      expect(raw).toMatch(/^status: done$/m);
      expect(raw).not.toMatch(/^archivedAt:/m);
      const updatedMatch = raw.match(/^updated: '?([^'\n]+)'?$/m);
      expect(updatedMatch).not.toBeNull();
      expect(new Date(updatedMatch![1]).getTime()).toBeGreaterThan(
        new Date('2026-03-02T00:00:00.000Z').getTime()
      );

      // Body and review section survive verbatim
      expect(raw).toContain('Body survives archiving and restoring.');
      expect(raw).toContain('## Review Comments');
      expect(raw).toContain('- **src/a.ts:12** - Needs a guard clause.');

      // The archived source is unlinked, and no temp file is left behind
      const archiveFiles = await fs.readdir(archiveDir);
      expect(archiveFiles.filter((f) => f.startsWith(`${id}-`))).toHaveLength(0);
      expect(activeFiles.filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
    });
  });

  describe('Task deletion with orphaned files', () => {
    it('should cleanup all orphaned files when deleting tasks with title changes', async () => {
      // Create a task
      const task = await service.createTask({ title: 'Original Title' });

      // Change title twice
      await service.updateTask(task.id, { title: 'Updated Title' });
      await service.updateTask(task.id, { title: 'Final Title' });

      // Manually create orphaned files to simulate stale slugs
      const orphanedFile1 = path.join(tasksDir, `${task.id}-updated-title.md`);
      await fs.copyFile(path.join(tasksDir, `${task.id}-final-title.md`), orphanedFile1);

      // Verify we have multiple files for the same task
      let activeFiles = await fs.readdir(tasksDir);
      const taskFiles = activeFiles.filter((f) => f.startsWith(`${task.id}-`));
      expect(taskFiles.length).toBeGreaterThan(1);

      // Delete the task
      const result = await service.deleteTask(task.id);
      expect(result).toBe(true);

      // Verify ALL files for this task are removed
      activeFiles = await fs.readdir(tasksDir);
      const remainingTaskFiles = activeFiles.filter((f) => f.startsWith(`${task.id}-`));
      expect(remainingTaskFiles.length).toBe(0);
    });
  });

  describe('Task lifecycle mutation serialization', () => {
    it('never resurrects a deleted task when deleteTask races updateTask', async () => {
      // withFileLock guards individual file ops, but it locks on the file
      // *path*. updateTask reads the task outside its lock and falls back to
      // that stale read once deleteTask has unlinked the file and invalidated
      // the cache; a title change even locks a different pathname. The
      // per-task-ID mutex must serialize these so the delete always wins and
      // the unlinked file is never rewritten.
      const task = await service.createTask({ title: 'race-test' });
      const id = task.id;

      await Promise.allSettled([
        service.deleteTask(id),
        service.updateTask(id, { title: 'changed title' }),
      ]);

      // The task must end deleted — never a resurrected cache entry…
      expect(await service.getTask(id)).toBeNull();
      // …and never a rewritten file on disk.
      const files = await fs.readdir(tasksDir);
      expect(files.filter((f) => f.startsWith(`${id}-`))).toHaveLength(0);
    });
  });
});
